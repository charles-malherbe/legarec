package fr.legarec.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.SizeF
import android.view.View
import android.widget.RemoteViews
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** Below this height, only what waits for the reader first is shown. */
private const val TALL = 164

/** A number of the widget: its name in the application, its place, what it counts, and the page it opens. */
private enum class Count(val key: String, val box: Int, val number: Int, val said: Int, val page: String, val first: Boolean = false) {
  REMINDERS("reminders", R.id.legarec_widget_reminders, R.id.legarec_widget_reminders_count, R.plurals.legarec_widget_reminders, "relances", true),
  DEPOSITS("deposits", R.id.legarec_widget_deposits, R.id.legarec_widget_deposits_count, R.plurals.legarec_widget_deposits, "depots", true),
  CALLS("calls", R.id.legarec_widget_calls, R.id.legarec_widget_calls_count, R.plurals.legarec_widget_calls, "appels"),
  EMAILS("emails", R.id.legarec_widget_emails, R.id.legarec_widget_emails_count, R.plurals.legarec_widget_emails, "e-mails"),
  SMS("sms", R.id.legarec_widget_sms, R.id.legarec_widget_sms_count, R.plurals.legarec_widget_sms, "sms"),
  LITIGATION("litigation", R.id.legarec_widget_litigation, R.id.legarec_widget_litigation_count, R.plurals.legarec_widget_litigation, "contentieux"),
}

/**
 * The widget of the home screen: what waits, as the application last read it, with the time. It never calls the server and
 * holds no session: a few numbers and a time are all that is kept for it, without a name, a case or an amount. The day after,
 * or once signed out, it asks to open the application: an old number would pass for the one of the day.
 */
class TodayWidget : AppWidgetProvider() {
  /** Placed, the phone started again, and every hour, for the day that ends. */
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = draw(context, manager, ids)

  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) = draw(context, manager, intArrayOf(id))

  companion object {
    private const val AT = "at"
    private val PARIS = ZoneId.of("Europe/Paris")
    private val TIME = DateTimeFormatter.ofPattern("HH:mm")

    private fun kept(context: Context) = context.getSharedPreferences("legarec.widget", Context.MODE_PRIVATE)
    private fun name(context: Context) = ComponentName(context, TodayWidget::class.java)

    /** A number left out is not shown: who does not decide on the deposits is not told how many wait. */
    fun show(context: Context, counts: Map<String, Int>) {
      val edit = kept(context).edit().clear().putLong(AT, System.currentTimeMillis())
      Count.entries.forEach { count -> counts[count.key]?.let { edit.putInt(count.key, it) } }
      edit.apply()
      refresh(context)
    }

    fun clear(context: Context) {
      kept(context).edit().clear().apply()
      refresh(context)
    }

    fun canAdd(context: Context): Boolean = AppWidgetManager.getInstance(context).isRequestPinAppWidgetSupported

    /** Android asks the person, who chooses the place. */
    fun add(context: Context): Boolean = canAdd(context) && AppWidgetManager.getInstance(context).requestPinAppWidget(name(context), null, null)

    private fun refresh(context: Context) {
      val manager = AppWidgetManager.getInstance(context)
      draw(context, manager, manager.getAppWidgetIds(name(context)))
    }

    private fun draw(context: Context, manager: AppWidgetManager, ids: IntArray) = ids.forEach { id ->
      val views =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          // The home screen takes the largest one that fits, upright or on its side.
          RemoteViews(mapOf(SizeF(180f, 110f) to views(context, false), SizeF(180f, TALL.toFloat()) to views(context, true)))
        } else {
          views(context, manager.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT) >= TALL)
        }
      manager.updateAppWidget(id, views)
    }

    private fun views(context: Context, tall: Boolean): RemoteViews {
      val kept = kept(context)
      val at = Instant.ofEpochMilli(kept.getLong(AT, 0)).atZone(PARIS)
      if (at.toLocalDate() != LocalDate.now(PARIS)) {
        val empty = RemoteViews(context.packageName, R.layout.legarec_widget_empty)
        empty.setOnClickPendingIntent(android.R.id.background, opening(context, null))
        return empty
      }
      val views = RemoteViews(context.packageName, R.layout.legarec_widget)
      views.setTextViewText(R.id.legarec_widget_time, context.getString(R.string.legarec_widget_read, at.format(TIME)))
      views.setOnClickPendingIntent(android.R.id.background, opening(context, null))
      views.setOnClickPendingIntent(R.id.legarec_widget_search, opening(context, "recherche"))
      views.setViewVisibility(R.id.legarec_widget_more, if (tall) View.VISIBLE else View.GONE)
      Count.entries.forEach { count ->
        val known = kept.contains(count.key)
        views.setViewVisibility(count.box, if (known) View.VISIBLE else View.GONE)
        if (known) {
          val number = kept.getInt(count.key, 0)
          val said = context.resources.getQuantityString(count.said, number)
          views.setTextViewText(count.number, if (number > 999) "999+" else number.toString())
          views.setContentDescription(count.box, "$number $said")
          views.setOnClickPendingIntent(count.box, opening(context, count.page))
          if (count.first) {
            views.setTextViewText(if (count == Count.REMINDERS) R.id.legarec_widget_reminders_label else R.id.legarec_widget_deposits_label, said)
            views.setInt(count.box, "setBackgroundResource", if (number > 0) R.drawable.legarec_widget_tile_waiting else R.drawable.legarec_widget_tile)
          }
        }
      }
      return views
    }

    /** A page opens as a link does (`+native-intent.ts`), behind the same sign-in and the same lock. */
    private fun opening(context: Context, page: String?): PendingIntent {
      val app = context.packageName
      val intent = Intent().setClassName(app, "$app.MainActivity").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      if (page == null) {
        intent.setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
      } else {
        val scheme = if (app.endsWith(".demo")) "legarec-demo" else "legarec"
        intent.setAction(Intent.ACTION_VIEW).setData(Uri.parse("$scheme://$page"))
      }
      return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
  }
}
