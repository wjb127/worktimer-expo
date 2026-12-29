package kr.codeatlas.filltime.alarm

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import java.util.Calendar
import java.util.UUID

object AlarmScheduler {
  const val EXTRA_ID = "kr.codeatlas.filltime.alarm.ID"
  const val ACTION_FIRE = "kr.codeatlas.filltime.alarm.FIRE"

  // 미션 알람을 끄면 1분, 미션을 시작하면 3분 뒤 다시 울린다 (iOS 와 같은 값)
  const val STOP_FOLLOW_UP_SEC = 60L
  const val MISSION_FOLLOW_UP_SEC = 180L

  private fun manager(ctx: Context) = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager

  fun canScheduleExact(ctx: Context): Boolean =
    Build.VERSION.SDK_INT < Build.VERSION_CODES.S || manager(ctx).canScheduleExactAlarms()

  private fun requestCode(id: String) = id.uppercase().hashCode()

  private fun firePendingIntent(ctx: Context, id: String, flags: Int): PendingIntent? {
    val i = Intent(ctx, AlarmReceiver::class.java).setAction(ACTION_FIRE).putExtra(EXTRA_ID, id.uppercase())
    return PendingIntent.getBroadcast(ctx, requestCode(id), i, flags or PendingIntent.FLAG_IMMUTABLE)
  }

  // 다음 울릴 시각 — 요일이 비면 오늘(지났으면 내일) 한 번
  fun nextTrigger(hour: Int, minute: Int, weekdays: List<Int>, now: Long = System.currentTimeMillis()): Long {
    val c = Calendar.getInstance().apply {
      timeInMillis = now
      set(Calendar.HOUR_OF_DAY, hour); set(Calendar.MINUTE, minute)
      set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
    }
    if (weekdays.isEmpty()) {
      if (c.timeInMillis <= now) c.add(Calendar.DAY_OF_YEAR, 1)
      return c.timeInMillis
    }
    for (i in 0..7) {
      val dow = c.get(Calendar.DAY_OF_WEEK) - 1 // 0=일
      if (weekdays.contains(dow) && c.timeInMillis > now) return c.timeInMillis
      c.add(Calendar.DAY_OF_YEAR, 1)
    }
    return c.timeInMillis
  }

  fun arm(ctx: Context, cfg: AlarmConfig) {
    val pi = firePendingIntent(ctx, cfg.id, PendingIntent.FLAG_UPDATE_CURRENT) ?: return
    // 잠금화면·상태바의 다음 알람 표시를 누르면 앱이 열린다
    val launch = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)
    val show = launch?.let {
      PendingIntent.getActivity(ctx, requestCode(cfg.id) + 1, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
    // setAlarmClock: 도즈 모드에서도 정시에 울리고, 시스템이 '알람'으로 취급한다
    // OS 예약이 성공한 뒤에만 저장해 권한 거부(SecurityException) 시 유령 설정 잔존을 막는다
    manager(ctx).setAlarmClock(AlarmManager.AlarmClockInfo(cfg.triggerAt, show), pi)
    AlarmStore.save(ctx, cfg)
  }

  fun disarm(ctx: Context, id: String) {
    firePendingIntent(ctx, id, PendingIntent.FLAG_NO_CREATE)?.let {
      manager(ctx).cancel(it)
      it.cancel()
    }
    AlarmStore.remove(ctx, id)
  }

  // 예약만 다시 걸 때(수정·저장) — 진행 중인 미션 재알람은 그대로 둔다(라벨만 바꿔도 미션을 빠져나가면 안 된다)
  fun cancelSchedule(ctx: Context, id: String) {
    disarm(ctx, id)
    disarm(ctx, snoozeId(id))
  }

  // 알람 삭제·끄기 — 다시 알림·미션 재알람까지 같이 끈다(지운 알람이 계속 울리지 않게)
  fun cancelChain(ctx: Context, id: String) {
    cancelSchedule(ctx, id)
    AlarmStore.pendingFor(ctx, id)?.let {
      disarm(ctx, it.followUpId)
      AlarmStore.clearPending(ctx, it.rootId)
    }
  }

  fun snoozeId(id: String) = "${id.uppercase()}-SNOOZE"

  // 울린 직후 — 반복이면 다음 회차를 바로 건다, 한 번이면 목록에서 뺀다
  fun afterFire(ctx: Context, cfg: AlarmConfig) {
    if (cfg.kind == "main" && cfg.weekdays.isNotEmpty()) {
      arm(ctx, cfg.copy(triggerAt = nextTrigger(cfg.hour, cfg.minute, cfg.weekdays)))
    } else {
      AlarmStore.remove(ctx, cfg.id)
    }
  }

  fun snooze(ctx: Context, cfg: AlarmConfig) {
    if (cfg.snoozeMinutes <= 0) return
    val root = cfg.rootId
    arm(
      ctx,
      cfg.copy(
        id = snoozeId(root), rootId = root, kind = "snooze", weekdays = emptyList(),
        triggerAt = System.currentTimeMillis() + cfg.snoozeMinutes * 60_000L,
      ),
    )
  }

  // 미션 알람을 끄거나 미션을 시작했을 때 — 재알람 예약 + 미션 대기 기록.
  // cfg 는 지금 울린 알람의 설정을 그대로 받는다(한 번 알람·재알람은 울리는 순간 저장소에서 빠지므로 id 로 다시 찾으면 안 된다).
  fun armFollowUp(ctx: Context, cfg: AlarmConfig, delaySec: Long) {
    if (!cfg.hasMission) return
    // 같은 사슬에 재알람은 하나만 — 이 사슬의 이전 재알람만 치운다(다른 알람의 재알람은 그대로)
    AlarmStore.pendingFor(ctx, cfg.rootId)?.let { if (!it.followUpId.equals(cfg.id, true)) disarm(ctx, it.followUpId) }
    val fu = UUID.randomUUID().toString().uppercase()
    arm(
      ctx,
      cfg.copy(
        id = fu, rootId = cfg.rootId, kind = "followup", weekdays = emptyList(),
        label = cfg.label.ifEmpty { "미션을 끝내야 꺼져요" },
        triggerAt = System.currentTimeMillis() + delaySec * 1000,
      ),
    )
    AlarmStore.setPending(
      ctx,
      PendingMission(cfg.rootId, fu, cfg.mission, cfg.level, cfg.label, System.currentTimeMillis().toDouble()),
    )
  }

  // 재부팅·업데이트·시각 변경 후 — 저장된 예약을 다시 건다
  fun rearmAll(ctx: Context) {
    if (!canScheduleExact(ctx)) return
    val now = System.currentTimeMillis()
    for (c in AlarmStore.all(ctx)) {
      try {
        when {
          c.kind == "main" && c.weekdays.isNotEmpty() ->
            arm(ctx, c.copy(triggerAt = nextTrigger(c.hour, c.minute, c.weekdays, now)))
          // 한 번 알람 — 아직 안 울렸으면 현지 시각 기준으로 다시 계산(시간대가 바뀌어도 07:00 은 07:00)
          c.kind == "main" && !c.fixed && c.triggerAt > now ->
            arm(ctx, c.copy(triggerAt = nextTrigger(c.hour, c.minute, emptyList(), now)))
          c.triggerAt > now -> arm(ctx, c)
          // 꺼진 동안 지나간 재알람은 곧바로 울린다(미션을 안 끝냈으니까)
          c.kind == "followup" -> arm(ctx, c.copy(triggerAt = now + 10_000))
          else -> AlarmStore.remove(ctx, c.id)
        }
      } catch (_: SecurityException) {
        return
      } catch (_: Exception) {
        // 개별 알람 복구 실패가 나머지 알람 복구를 막지 않게
      }
    }
  }
}
