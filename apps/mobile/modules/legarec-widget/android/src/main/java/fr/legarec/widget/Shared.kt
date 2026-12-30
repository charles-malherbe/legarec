package fr.legarec.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.util.SizeF
import android.widget.RemoteViews
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter

private val PARIS = ZoneId.of("Europe/Paris")
private val TIME = DateTimeFormatter.ofPattern("HH:mm")

/** When the application read what it gave, if that was today. */
internal fun readToday(at: Long): ZonedDateTime? = Instant.ofEpochMilli(at).atZone(PARIS).takeIf { it.toLocalDate() == LocalDate.now(PARIS) }

internal fun said(context: Context, at: ZonedDateTime): String = context.getString(R.string.legarec_widget_read, at.format(TIME))

internal fun placed(context: Context, widget: Class<*>): IntArray = AppWidgetManager.getInstance(context).getAppWidgetIds(ComponentName(context, widget))

/** One drawing with its second line, from this height on, and one without. */
internal fun draw(context: Context, ids: IntArray, tall: Int, views: (Boolean) -> RemoteViews) {
  val manager = AppWidgetManager.getInstance(context)
  ids.forEach { id ->
    val drawn =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        // The home screen takes the largest one that fits, upright or on its side.
        RemoteViews(mapOf(SizeF(180f, 110f) to views(false), SizeF(180f, tall.toFloat()) to views(true)))
      } else {
        views(manager.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT) >= tall)
      }
    manager.updateAppWidget(id, drawn)
  }
}

/** Nothing of the day to show: a sentence, and the application behind it. */
internal fun empty(context: Context, text: Int = R.string.legarec_widget_open): RemoteViews {
  val views = RemoteViews(context.packageName, R.layout.legarec_widget_empty)
  views.setTextViewText(R.id.legarec_widget_empty_text, context.getString(text))
  views.setOnClickPendingIntent(android.R.id.background, opening(context, null))
  return views
}

/** A page opens as a link does (`+native-intent.ts`), behind the same sign-in and the same lock. */
internal fun opening(context: Context, page: String?): PendingIntent {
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
