package fr.legarec.widget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** What the application tells its widgets (apps/mobile/src/lib/widget.ts). */
class WidgetModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private val manager: AppWidgetManager
    get() = AppWidgetManager.getInstance(context)

  override fun definition() = ModuleDefinition {
    Name("LegarecWidget")

    Function("show") { counts: Map<String, Int> ->
      TodayWidget.show(context, counts)
    }
    Function("showFirm") { words: Map<String, String>, percent: Int?, at: Double ->
      FirmWidget.show(context, words, percent, at.toLong())
    }
    Function("reserveFirm") {
      FirmWidget.reserve(context)
    }
    Function("clear") {
      TodayWidget.clear(context)
      FirmWidget.clear(context)
    }
    Function("canAdd") {
      manager.isRequestPinAppWidgetSupported
    }
    // Android asks the person, who chooses the place.
    Function("add") { firm: Boolean ->
      val widget = if (firm) FirmWidget::class.java else TodayWidget::class.java
      manager.isRequestPinAppWidgetSupported && manager.requestPinAppWidget(ComponentName(context, widget), null, null)
    }
  }
}
