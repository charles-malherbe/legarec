package fr.legarec.phone

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** The 3CX application of the phone (apps/mobile/src/lib/links.ts). */
private const val TCX = "com.tcx.sipphone14"

/**
 * Hands a number to 3CX itself, whichever application the phone uses for its calls. 3CX shows the number: the person presses
 * its call button. No permission is asked for, and no call is ever placed from here.
 */
class PhoneModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("LegarecPhone")

    Function("hasTcx") {
      context.packageManager.getLaunchIntentForPackage(TCX) != null
    }
    Function("dialWithTcx") { number: String ->
      // The two ways an application says that it takes a number.
      listOf(Intent.ACTION_DIAL, Intent.ACTION_VIEW).any { action -> open(Intent(action, Uri.fromParts("tel", number, null)).setPackage(TCX)) }
    }
    Function("openTcx") {
      context.packageManager.getLaunchIntentForPackage(TCX)?.let { open(it) } ?: false
    }
  }

  private fun open(intent: Intent): Boolean =
    try {
      context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      true
    } catch (_: ActivityNotFoundException) {
      false
    } catch (_: SecurityException) {
      false
    }
}
