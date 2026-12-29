package kr.codeatlas.filltime.alarm

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import org.json.JSONObject

// 울리는 중인 알람 — 소리·진동·전체 화면 알림. 한 번에 하나만 울린다.
class AlarmService : Service() {
  companion object {
    const val ACTION_RING = "kr.codeatlas.filltime.alarm.RING"
    const val ACTION_STOP = "kr.codeatlas.filltime.alarm.STOP"
    const val ACTION_SNOOZE = "kr.codeatlas.filltime.alarm.SNOOZE"
    const val ACTION_MISSION = "kr.codeatlas.filltime.alarm.MISSION"
    // 미션을 끝냈을 때 — 재알람 없이 조용히 멈춘다
    const val ACTION_SNOOZE_NONE = "kr.codeatlas.filltime.alarm.SILENCE"
    const val EXTRA_CFG = "kr.codeatlas.filltime.alarm.CFG"
    const val CHANNEL = "filltime_alarm"
    const val NOTIF_ID = 4200
    // 아무도 안 끄면 5분 뒤 멈춘다(미션 알람은 1분 뒤 다시 울린다)
    const val AUTO_STOP_MS = 5 * 60_000L

    @Volatile var ringing: AlarmConfig? = null
  }

  private var player: MediaPlayer? = null
  private var vibrator: Vibrator? = null
  private var wake: PowerManager.WakeLock? = null
  private val handler = Handler(Looper.getMainLooper())
  private val autoStop = Runnable { finish(armFollowUp = true) }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val actionId = intent?.getStringExtra(AlarmScheduler.EXTRA_ID)
    val matchesRinging = {
      val cur = ringing
      cur != null && (actionId.isNullOrEmpty() || cur.id.equals(actionId, true) || cur.rootId.equals(actionId, true))
    }
    when (intent?.action) {
      ACTION_RING -> {
        val raw = intent.getStringExtra(EXTRA_CFG)
        val cfg = raw?.let { try { AlarmConfig.fromJson(JSONObject(it)) } catch (_: Exception) { null } }
        if (cfg == null) {
          // startForegroundService로 띄워진 직후 바로 stopSelf하면 FGS 미시작 ANR이 발생할 수 있어 즉시 올렸다 내린다
          ensureChannel()
          val stub = NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle("필타임 알람")
            .build()
          val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK else 0
          try { ServiceCompat.startForeground(this, NOTIF_ID, stub, type) } catch (_: Exception) {}
          ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
          stopSelf()
          return START_NOT_STICKY
        }
        ring(cfg)
      }
      ACTION_STOP -> if (matchesRinging()) finish(armFollowUp = true)
      ACTION_SNOOZE_NONE -> if (matchesRinging()) finish(armFollowUp = false)
      ACTION_SNOOZE -> {
        if (matchesRinging()) {
          ringing?.let { AlarmScheduler.snooze(this, it) }
          finish(armFollowUp = false)
        }
      }
      ACTION_MISSION -> {
        if (matchesRinging()) {
          ringing?.let { AlarmScheduler.armFollowUp(this, it, AlarmScheduler.MISSION_FOLLOW_UP_SEC) }
          finish(armFollowUp = false)
        }
      }
      else -> if (ringing == null) stopSelf()
    }
    return START_NOT_STICKY
  }

  private fun ring(cfg: AlarmConfig) {
    // 이미 울리는 중이면 앞의 것을 멈추고 새 것으로 바꾼다.
    // 앞의 것이 미션 알람(다른 사슬)이면 그냥 놓치지 않게 1분 뒤 재알람을 건다.
    ringing?.let { old ->
      stopSound()
      if (old.hasMission && !old.rootId.equals(cfg.rootId, true)) {
        AlarmScheduler.armFollowUp(this, old, AlarmScheduler.STOP_FOLLOW_UP_SEC)
      }
    }
    ringing = cfg
    val n = buildNotification(cfg)
    val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK else 0
    ServiceCompat.startForeground(this, NOTIF_ID, n, type)

    val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
    wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "filltime:alarm").apply { acquire(AUTO_STOP_MS + 10_000) }
    startSound(cfg.sound)
    startVibration()
    handler.removeCallbacks(autoStop)
    handler.postDelayed(autoStop, AUTO_STOP_MS)

    // 화면이 켜져 있어도 알람 화면을 바로 띄운다(전체 화면 알림은 잠금 상태에서만 자동으로 뜬다)
    try {
      startActivity(AlarmActivity.intent(this, cfg).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: Exception) {
      // 백그라운드 실행 제한 — 알림(전체 화면·버튼)으로 대신한다
    }
  }

  private fun startSound(sound: String) {
    // 고른 알람음(res/raw)이 있으면 그것, 없으면 시스템 알람음
    val rawId = if (sound.isNotEmpty()) resources.getIdentifier(sound, "raw", packageName) else 0
    val uri = if (rawId != 0) Uri.parse("android.resource://$packageName/$rawId") else RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
      ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
      ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
    try {
      player = MediaPlayer().apply {
        setAudioAttributes(
          AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build(),
        )
        setDataSource(this@AlarmService, uri)
        isLooping = true
        prepare()
        start()
      }
    } catch (_: Exception) {
      player = null
    }
  }

  private fun startVibration() {
    val v = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      (getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
    } else {
      @Suppress("DEPRECATION") getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
    }
    vibrator = v
    val pattern = longArrayOf(0, 800, 600)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      v.vibrate(
        VibrationEffect.createWaveform(pattern, 0),
        AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build(),
      )
    } else {
      @Suppress("DEPRECATION") v.vibrate(pattern, 0)
    }
  }

  private fun stopSound() {
    try { player?.stop() } catch (_: Exception) {}
    player?.release(); player = null
    vibrator?.cancel(); vibrator = null
    handler.removeCallbacks(autoStop)
    wake?.let { if (it.isHeld) it.release() }; wake = null
  }

  // armFollowUp: 미션 알람을 미션 없이 끈 경우 1분 뒤 다시 울린다
  private fun finish(armFollowUp: Boolean) {
    val cfg = ringing
    stopSound()
    ringing = null
    if (armFollowUp && cfg != null && cfg.hasMission) {
      AlarmScheduler.armFollowUp(this, cfg, AlarmScheduler.STOP_FOLLOW_UP_SEC)
    }
    sendBroadcast(Intent(AlarmActivity.ACTION_CLOSE).setPackage(packageName))
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  override fun onDestroy() {
    stopSound()
    super.onDestroy()
  }

  private fun ensureChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val nm = getSystemService(NotificationManager::class.java)
    if (nm.getNotificationChannel(CHANNEL) != null) return
    nm.createNotificationChannel(
      NotificationChannel(CHANNEL, "알람", NotificationManager.IMPORTANCE_HIGH).apply {
        description = "설정한 시각에 울리는 알람"
        setSound(null, null) // 소리는 서비스가 알람 볼륨으로 직접 낸다
        enableVibration(false)
        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        setBypassDnd(true)
      },
    )
  }

  private fun buildNotification(cfg: AlarmConfig): Notification {
    ensureChannel()
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    val full = PendingIntent.getActivity(this, 1, AlarmActivity.intent(this, cfg), flags)
    val title = cfg.label.ifEmpty { "필타임 알람" }
    val b = NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
      .setContentTitle(title)
      .setContentText(if (cfg.hasMission) "미션을 끝내야 알람이 꺼져요" else "알람이 울리고 있어요")
      .setCategory(NotificationCompat.CATEGORY_ALARM)
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setOngoing(true)
      .setAutoCancel(false)
      .setContentIntent(full)
      .setFullScreenIntent(full, true)

    if (cfg.hasMission) {
      val mission = PendingIntent.getActivity(
        this, 2, AlarmActivity.intent(this, cfg).setAction(ACTION_MISSION), flags,
      )
      b.addAction(0, "미션 시작", mission)
    } else if (cfg.snoozeMinutes > 0) {
      b.addAction(0, "다시 알림 ${cfg.snoozeMinutes}분", broadcast(ACTION_SNOOZE, cfg, 3))
    }
    b.addAction(0, "끄기", broadcast(ACTION_STOP, cfg, 4))
    return b.build()
  }

  private fun broadcast(action: String, cfg: AlarmConfig, code: Int): PendingIntent =
    PendingIntent.getBroadcast(
      this, code,
      Intent(this, AlarmReceiver::class.java).setAction(action).putExtra(AlarmScheduler.EXTRA_ID, cfg.id),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
}
