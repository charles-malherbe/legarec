package fr.legarec.widget

import android.content.Context
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** What the application tells its widget (apps/mobile/src/lib/widget.ts). */
class WidgetModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("LegarecWidget")

    Function("show") { reminders: Int, deposits: Int? ->
      TodayWidget.show(context, reminders, deposits)
    }
    Function("clear") {
      TodayWidget.clear(context)
    }
    Function("canAdd") {
      TodayWidget.canAdd(context)
    }
    Function("add") {
      TodayWidget.add(context)
    }
  }
}
