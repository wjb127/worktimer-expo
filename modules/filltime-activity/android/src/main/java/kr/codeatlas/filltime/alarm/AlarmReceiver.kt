package kr.codeatlas.filltime.alarm

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat

// 예약 시각 도착 + 알림의 "끄기"·"다시 알림" 버튼
class AlarmReceiver : BroadcastReceiver() {
  override fun onReceive(ctx: Context, intent: Intent) {
    val id = intent.getStringExtra(AlarmScheduler.EXTRA_ID) ?: return
    when (intent.action) {
      AlarmScheduler.ACTION_FIRE -> {
        val cfg = AlarmStore.config(ctx, id) ?: return
        AlarmScheduler.afterFire(ctx, cfg)
        // 정확한 알람으로 깨어난 직후라 백그라운드에서도 포그라운드 서비스를 시작할 수 있다
        val s = Intent(ctx, AlarmService::class.java).setAction(AlarmService.ACTION_RING)
          .putExtra(AlarmScheduler.EXTRA_ID, id)
          .putExtra(AlarmService.EXTRA_CFG, cfg.toJson().toString())
        ContextCompat.startForegroundService(ctx, s)
      }
      AlarmService.ACTION_STOP, AlarmService.ACTION_SNOOZE -> {
        ctx.startService(Intent(ctx, AlarmService::class.java).setAction(intent.action).putExtras(intent))
      }
    }
  }
}

class AlarmBootReceiver : BroadcastReceiver() {
  override fun onReceive(ctx: Context, intent: Intent) {
    AlarmScheduler.rearmAll(ctx)
  }
}
