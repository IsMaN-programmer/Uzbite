package uz.uzbite.device

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.AssetManager
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.FileNotFoundException

class UzBiteDeviceModule : Module() {
  private var assetServer: LocalSiteServer? = null
  private var recognizer: SpeechRecognizer? = null
  private var speechId: String? = null
  private val main = Handler(Looper.getMainLooper())

  override fun definition() = ModuleDefinition {
    Name("UzBiteDevice")
    Events("onSpeech")

    AsyncFunction("startLocalSite") {
      val assets = requireNotNull(appContext.reactContext).assets
      try {
        assets.open("uzbite-web/index.html").close()
      } catch (_: FileNotFoundException) {
        return@AsyncFunction null
      }
      synchronized(this@UzBiteDeviceModule) {
        if (assetServer == null) {
          assetServer = LocalSiteServer { path -> assets.open("uzbite-web/$path", AssetManager.ACCESS_RANDOM) }
        }
      }
      "http://${LocalSiteServer.HOST}"
    }

    AsyncFunction("dial") { phone: String ->
      require(phone.matches(Regex("\\+?[0-9]{5,20}")))
      val activity = requireNotNull(appContext.currentActivity)
      activity.startActivity(Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", phone, null)))
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("startSpeech") { id: String, language: String -> startSpeech(id, language) }.runOnQueue(Queues.MAIN)
    AsyncFunction("finishSpeech") { id: String -> if (id == speechId) recognizer?.stopListening() }.runOnQueue(Queues.MAIN)
    AsyncFunction("cancelSpeech") { id: String -> if (id == speechId) releaseSpeech() }.runOnQueue(Queues.MAIN)

    OnActivityEntersBackground {
      main.post { speechId?.let { complete(it, error = "aborted") } }
    }
    OnDestroy {
      main.post { releaseSpeech() }
      synchronized(this@UzBiteDeviceModule) {
        runCatching { assetServer?.close() }
        assetServer = null
      }
    }
  }

  private fun startSpeech(id: String, language: String) {
    releaseSpeech()
    val context = requireNotNull(appContext.reactContext)
    speechId = id
    if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
      complete(id, error = "not-allowed")
      return
    }
    if (!SpeechRecognizer.isRecognitionAvailable(context)) {
      complete(id, error = "unsupported")
      return
    }

    try {
      val speech = SpeechRecognizer.createSpeechRecognizer(context)
      recognizer = speech
      speech.setRecognitionListener(object : RecognitionListener {
        private fun transcript(bundle: Bundle?) = bundle?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim().orEmpty()

        override fun onReadyForSpeech(params: Bundle?) = emitSpeech(id, "ready")
        override fun onBeginningOfSpeech() = Unit
        override fun onRmsChanged(rmsdB: Float) = Unit
        override fun onBufferReceived(buffer: ByteArray?) = Unit
        override fun onEndOfSpeech() = Unit
        override fun onEvent(eventType: Int, params: Bundle?) = Unit
        override fun onPartialResults(partialResults: Bundle?) = emitSpeech(id, "text", transcript(partialResults))
        override fun onResults(results: Bundle?) {
          val text = transcript(results)
          if (text.isEmpty()) complete(id, error = "no-speech") else complete(id, text = text)
        }
        override fun onError(error: Int) = complete(id, error = when (error) {
          SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "not-allowed"
          SpeechRecognizer.ERROR_SPEECH_TIMEOUT, SpeechRecognizer.ERROR_NO_MATCH -> "no-speech"
          SpeechRecognizer.ERROR_AUDIO -> "audio-capture"
          SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "network"
          else -> "unavailable"
        })
      })
      speech.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
        putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
      })
    } catch (_: Exception) {
      complete(id, error = "unavailable")
    }
  }

  private fun emitSpeech(id: String, type: String, text: String = "", error: String? = null) {
    if (id == speechId) sendEvent("onSpeech", mapOf("id" to id, "type" to type, "text" to text, "error" to error))
  }

  private fun complete(id: String, text: String = "", error: String? = null) {
    if (id != speechId) return
    emitSpeech(id, if (error == null) "result" else "error", text, error)
    releaseSpeech()
  }

  private fun releaseSpeech() {
    speechId = null
    recognizer?.destroy()
    recognizer = null
  }
}
