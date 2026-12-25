package fr.legarec.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.view.View
import android.widget.RemoteViews
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * The widget of the home screen: two numbers of the day, as the application last read them, with the time. It never calls the
 * server and holds no session: two numbers and a time are all that is kept for it, without a name, a case or an amount. The
 * day after, or once signed out, it asks to open the application: an old number would pass for the one of the day.
 */
class TodayWidget : AppWidgetProvider() {
  /** Placed, resized, the phone started again, and every hour, for the day that ends. */
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    manager.updateAppWidget(ids, views(context))
  }

  companion object {
    private const val REMINDERS = "reminders"
    private const val DEPOSITS = "deposits"
    private const val AT = "at"
    private val PARIS = ZoneId.of("Europe/Paris")
    private val TIME = DateTimeFormatter.ofPattern("HH:mm")

    private fun kept(context: Context) = context.getSharedPreferences("legarec.widget", Context.MODE_PRIVATE)
    private fun name(context: Context) = ComponentName(context, TodayWidget::class.java)

    /** `deposits`: null for who does not decide on them. */
    fun show(context: Context, reminders: Int, deposits: Int?) {
      val edit = kept(context).edit().putInt(REMINDERS, reminders).putLong(AT, System.currentTimeMillis())
      if (deposits == null) edit.remove(DEPOSITS) else edit.putInt(DEPOSITS, deposits)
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
      val ids = manager.getAppWidgetIds(name(context))
      if (ids.isNotEmpty()) manager.updateAppWidget(ids, views(context))
    }

    private fun views(context: Context): RemoteViews {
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

      val reminders = kept.getInt(REMINDERS, 0)
      val remindersLabel = context.resources.getQuantityString(R.plurals.legarec_widget_reminders, reminders)
      views.setTextViewText(R.id.legarec_widget_reminders_count, reminders.toString())
      views.setTextViewText(R.id.legarec_widget_reminders_label, remindersLabel)
      views.setContentDescription(R.id.legarec_widget_reminders, "$reminders $remindersLabel")
      views.setOnClickPendingIntent(R.id.legarec_widget_reminders, opening(context, "relances"))

      val decides = kept.contains(DEPOSITS)
      views.setViewVisibility(R.id.legarec_widget_deposits, if (decides) View.VISIBLE else View.GONE)
      if (decides) {
        val deposits = kept.getInt(DEPOSITS, 0)
        val depositsLabel = context.resources.getQuantityString(R.plurals.legarec_widget_deposits, deposits)
        views.setTextViewText(R.id.legarec_widget_deposits_count, deposits.toString())
        views.setTextViewText(R.id.legarec_widget_deposits_label, depositsLabel)
        views.setContentDescription(R.id.legarec_widget_deposits, "$deposits $depositsLabel")
        views.setOnClickPendingIntent(R.id.legarec_widget_deposits, opening(context, "depots"))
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
