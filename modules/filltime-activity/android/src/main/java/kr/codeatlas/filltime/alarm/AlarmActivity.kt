package kr.codeatlas.filltime.alarm

import android.app.Activity
import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

// 잠금화면 위에 뜨는 알람 화면 — 미션 알람은 "미션 시작"이 주 버튼, 끄면 1분 뒤 다시 울린다.
class AlarmActivity : Activity() {
  companion object {
    const val ACTION_CLOSE = "kr.codeatlas.filltime.alarm.CLOSE"

    fun intent(ctx: Context, cfg: AlarmConfig): Intent =
      Intent(ctx, AlarmActivity::class.java)
        .putExtra(AlarmService.EXTRA_CFG, cfg.toJson().toString())
        .addFlags(Intent.FLAG_ACTIVITY_NO_USER_ACTION)
  }

  private lateinit var cfg: AlarmConfig
  // 미션 시작 후 잠금 해제 창이 떠 있는 동안 — 서비스가 보내는 닫기 신호로 끝내면 잠금 해제가 취소된다
  private var dismissing = false
  // 화면이 다른 알람으로 바뀔 때마다 올린다 — 앞 알람의 잠금 해제 콜백이 새 알람 화면을 닫지 않게
  private var generation = 0
  private val closer = object : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) { if (!dismissing) finish() }
  }

  private fun parseCfg(i: Intent): AlarmConfig? =
    i.getStringExtra(AlarmService.EXTRA_CFG)?.let { try { AlarmConfig.fromJson(JSONObject(it)) } catch (_: Exception) { null } }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      setShowWhenLocked(true); setTurnScreenOn(true)
    } else {
      @Suppress("DEPRECATION")
      window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
    }
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

    val parsed = parseCfg(intent)
    if (parsed == null) { finish(); return }
    cfg = parsed

    ContextCompat.registerReceiver(this, closer, IntentFilter(ACTION_CLOSE), ContextCompat.RECEIVER_NOT_EXPORTED)
    setContentView(buildView())

    if (intent.action == AlarmService.ACTION_MISSION) startMission()
  }

  override fun onNewIntent(i: Intent) {
    super.onNewIntent(i)
    setIntent(i)
    // 화면이 떠 있는 동안 다른 알람이 울리면 그 알람으로 화면을 바꾼다
    parseCfg(i)?.let {
      cfg = it
      dismissing = false
      generation++
      setContentView(buildView())
    }
    if (i.action == AlarmService.ACTION_MISSION) startMission()
  }

  override fun onDestroy() {
    try { unregisterReceiver(closer) } catch (_: Exception) {}
    super.onDestroy()
  }

  // 뒤로 가기로는 못 끈다
  @Deprecated("Deprecated in Java")
  override fun onBackPressed() {}

  private fun dp(v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()

  private fun buildView(): View {
    val brand = Color.parseColor("#3B82F6")
    val root = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER_HORIZONTAL
      setBackgroundColor(Color.parseColor("#090D16"))
      setPadding(dp(28), dp(96), dp(28), dp(48))
    }
    fun text(s: String, size: Float, color: Int, bold: Boolean = false) = TextView(this).apply {
      text = s; textSize = size; setTextColor(color); gravity = Gravity.CENTER
      if (bold) typeface = Typeface.DEFAULT_BOLD
    }
    root.addView(text(SimpleDateFormat("a h:mm", Locale.KOREA).format(Date()), 56f, Color.WHITE, true))
    root.addView(text(cfg.label.ifEmpty { "필타임 알람" }, 20f, Color.parseColor("#CBD5E1")).apply {
      setPadding(0, dp(8), 0, 0)
    })
    if (cfg.hasMission) {
      root.addView(text("미션을 끝내야 알람이 완전히 꺼져요", 15f, Color.parseColor("#94A3B8")).apply {
        setPadding(0, dp(16), 0, 0)
      })
    }
    root.addView(View(this), LinearLayout.LayoutParams(1, 0, 1f))

    fun button(label: String, primary: Boolean, onClick: () -> Unit) = Button(this).apply {
      text = label; textSize = 18f; isAllCaps = false
      setTextColor(if (primary) Color.WHITE else Color.parseColor("#E2E8F0"))
      background = GradientDrawable().apply {
        cornerRadius = dp(16).toFloat()
        setColor(if (primary) brand else Color.parseColor("#1F2937"))
      }
      setOnClickListener { onClick() }
    }
    val lp = { LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(60)).apply { topMargin = dp(12) } }

    if (cfg.hasMission) {
      root.addView(button("미션 시작", true) { startMission() }, lp())
      root.addView(button("끄기 (1분 뒤 다시 울려요)", false) { send(AlarmService.ACTION_STOP) }, lp())
    } else {
      if (cfg.snoozeMinutes > 0) {
        root.addView(button("다시 알림 ${cfg.snoozeMinutes}분", false) { send(AlarmService.ACTION_SNOOZE) }, lp())
      }
      root.addView(button("끄기", true) { send(AlarmService.ACTION_STOP) }, lp())
    }
    return root
  }

  private fun send(action: String) {
    try {
      startService(
        Intent(this, AlarmService::class.java)
          .setAction(action)
          .putExtra(AlarmScheduler.EXTRA_ID, cfg.id),
      )
    } catch (_: Exception) {}
    finish()
  }

  // 미션 시작 — 소리를 멈추고 3분 재알람을 건 뒤, 잠금을 풀고 앱의 미션 화면으로
  private fun startMission() {
    dismissing = true
    try {
      startService(
        Intent(this, AlarmService::class.java)
          .setAction(AlarmService.ACTION_MISSION)
          .putExtra(AlarmScheduler.EXTRA_ID, cfg.id),
      )
    } catch (_: Exception) {}
    // 서비스가 아직 떠 있지 않으면(알림에서 바로 온 경우 등) 여기서 직접 재알람을 건다
    if (AlarmService.ringing == null) {
      AlarmScheduler.armFollowUp(this, cfg, AlarmScheduler.MISSION_FOLLOW_UP_SEC)
    }
    val gen = generation
    val open = open@{
      if (gen != generation) return@open
      packageManager.getLaunchIntentForPackage(packageName)?.let {
        it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        startActivity(it)
      }
      finish()
    }
    val km = getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && km.isKeyguardLocked) {
      km.requestDismissKeyguard(this, object : KeyguardManager.KeyguardDismissCallback() {
        override fun onDismissSucceeded() { open() }
        override fun onDismissCancelled() { open() }
        override fun onDismissError() { open() }
      })
    } else {
      open()
    }
  }
}
