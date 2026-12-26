package fr.legarec.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews

/** Below this height, only what waits for the reader first is shown. */
private const val TALL = 164

/** A number of the widget: its name in the application, its place, what it counts, and the page it opens and, first ones, the colour of its tile while something waits. */
private enum class Count(val key: String, val box: Int, val number: Int, val said: Int, val page: String, val tile: Int? = null) {
  REMINDERS("reminders", R.id.legarec_widget_reminders, R.id.legarec_widget_reminders_count, R.plurals.legarec_widget_reminders, "relances", R.drawable.legarec_widget_tile_warning),
  DEPOSITS("deposits", R.id.legarec_widget_deposits, R.id.legarec_widget_deposits_count, R.plurals.legarec_widget_deposits, "depots", R.drawable.legarec_widget_tile_creditor),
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
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = refresh(context, ids)

  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) = refresh(context, intArrayOf(id))

  companion object {
    private const val AT = "at"

    private fun kept(context: Context) = context.getSharedPreferences("legarec.widget", Context.MODE_PRIVATE)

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

    private fun refresh(context: Context, ids: IntArray = placed(context, TodayWidget::class.java)) = draw(context, ids, TALL) { tall -> views(context, tall) }

    private fun views(context: Context, tall: Boolean): RemoteViews {
      val kept = kept(context)
      val at = readToday(kept.getLong(AT, 0)) ?: return empty(context)
      val views = RemoteViews(context.packageName, R.layout.legarec_widget)
      views.setTextViewText(R.id.legarec_widget_time, said(context, at))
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
          if (count.tile != null) {
            views.setTextViewText(if (count == Count.REMINDERS) R.id.legarec_widget_reminders_label else R.id.legarec_widget_deposits_label, said)
            views.setInt(count.box, "setBackgroundResource", if (number > 0) count.tile else R.drawable.legarec_widget_tile)
          }
        }
      }
      return views
    }
  }
}
