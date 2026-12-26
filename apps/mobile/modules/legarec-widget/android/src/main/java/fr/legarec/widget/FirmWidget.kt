package fr.legarec.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews

/** Below this height, only the month is shown. */
private const val TALL = 172

/** A figure under the month: its name in the application, its place, and the page it opens. */
private enum class Figure(val key: String, val box: Int, val value: Int, val label: Int, val page: String) {
  OUTSTANDING("outstanding", R.id.legarec_widget_outstanding, R.id.legarec_widget_outstanding_value, R.id.legarec_widget_outstanding_label, "debiteurs"),
  LATE("late", R.id.legarec_widget_late, R.id.legarec_widget_late_value, R.id.legarec_widget_late_label, "rapports"),
  DELAY("delay", R.id.legarec_widget_delay, R.id.legarec_widget_delay_value, R.id.legarec_widget_delay_label, "rapports"),
}

/**
 * The widget of the Director: the month of the firm. The application writes its few words (src/lib/firmWidget.ts), and gives
 * the amounts only once the person asked for them on this phone: until then, none is ever kept here.
 */
class FirmWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = refresh(context, ids)

  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) = refresh(context, intArrayOf(id))

  companion object {
    private const val AT = "at"
    private const val PERCENT = "percent"
    private const val RESERVED = "reserved"

    private fun kept(context: Context) = context.getSharedPreferences("legarec.widget.firm", Context.MODE_PRIVATE)

    /** `percent`: of the goal of the month; null without a goal. */
    fun show(context: Context, words: Map<String, String>, percent: Int?, at: Long) {
      val edit = kept(context).edit().clear().putLong(AT, at)
      words.forEach { (key, value) -> edit.putString("word.$key", value) }
      if (percent != null) edit.putInt(PERCENT, percent)
      edit.apply()
      refresh(context)
    }

    /** Someone else than the Director signed in on this phone. */
    fun reserve(context: Context) {
      kept(context).edit().clear().putBoolean(RESERVED, true).apply()
      refresh(context)
    }

    fun clear(context: Context) {
      kept(context).edit().clear().apply()
      refresh(context)
    }

    private fun refresh(context: Context, ids: IntArray = placed(context, FirmWidget::class.java)) = draw(context, ids, TALL) { tall -> views(context, tall) }

    private fun views(context: Context, tall: Boolean): RemoteViews {
      val kept = kept(context)
      if (kept.getBoolean(RESERVED, false)) return empty(context, R.string.legarec_widget_firm_reserved)
      val at = readToday(kept.getLong(AT, 0)) ?: return empty(context)
      val word = { key: String -> kept.getString("word.$key", null).orEmpty() }
      val views = RemoteViews(context.packageName, R.layout.legarec_widget_firm)
      views.setTextViewText(R.id.legarec_widget_time, said(context, at))
      views.setOnClickPendingIntent(android.R.id.background, opening(context, null))

      views.setTextViewText(R.id.legarec_widget_month_value, word("month"))
      views.setTextViewText(R.id.legarec_widget_month_label, word("monthLabel"))
      views.setTextViewText(R.id.legarec_widget_month_more, word("monthMore"))
      views.setViewVisibility(R.id.legarec_widget_month_progress, if (kept.contains(PERCENT)) View.VISIBLE else View.GONE)
      views.setProgressBar(R.id.legarec_widget_month_progress, 100, kept.getInt(PERCENT, 0), false)
      views.setContentDescription(R.id.legarec_widget_month, "${word("month")} ${word("monthLabel")}, ${word("monthMore")}")
      views.setOnClickPendingIntent(R.id.legarec_widget_month, opening(context, "rapports"))

      views.setViewVisibility(R.id.legarec_widget_more, if (tall) View.VISIBLE else View.GONE)
      Figure.entries.forEach { figure ->
        views.setTextViewText(figure.value, word(figure.key))
        views.setTextViewText(figure.label, word("${figure.key}Label"))
        views.setContentDescription(figure.box, word("${figure.key}Said"))
        views.setOnClickPendingIntent(figure.box, opening(context, figure.page))
      }
      return views
    }
  }
}
