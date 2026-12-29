package kr.codeatlas.filltime.alarm

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

class ScheduleOptions : Record {
  @Field var id: String = ""
  @Field var hour: Int = 7
  @Field var minute: Int = 0
  @Field var weekdays: List<Int> = emptyList()
  @Field var label: String = ""
  @Field var mission: String = "none"
  @Field var level: Int = 1
  @Field var snoozeMinutes: Int = 0
  @Field var fireInSeconds: Double? = null
  @Field var sound: String? = null
}

// JS 인터페이스는 iOS(FilltimeAlarmModule.swift)와 같다 — modules/filltime-activity/index.ts
class FilltimeAlarmModule : Module() {
  private val ctx: Context
    get() = appContext.reactContext ?: throw IllegalStateException("no context")

  private fun status(): String {
    val notifOk = NotificationManagerCompat.from(ctx).areNotificationsEnabled()
    return if (notifOk && AlarmScheduler.canScheduleExact(ctx)) "authorized" else "notDetermined"
  }

  override fun definition() = ModuleDefinition {
    Name("FilltimeAlarm")

    Function("isSupported") { true }

    Function("authorizationStatus") { status() }

    // 알림 권한은 JS(expo-notifications)가 먼저 묻는다. 여기서는 정확한 알람 권한만 챙긴다.
    AsyncFunction("requestAuthorization") {
      if (!AlarmScheduler.canScheduleExact(ctx) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        val i = Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:${ctx.packageName}"))
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try { ctx.startActivity(i) } catch (_: Exception) {}
      }
      status()
    }

    // Android 14+ 에서 전체 화면 알람이 꺼져 있으면 설정을 연다(잠금화면 위에 알람 화면이 뜨게)
    Function("canUseFullScreen") {
      if (Build.VERSION.SDK_INT >= 34) NotificationManagerCompat.from(ctx).canUseFullScreenIntent() else true
    }

    Function("openFullScreenSettings") {
      if (Build.VERSION.SDK_INT >= 34) {
        val i = Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:${ctx.packageName}"))
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try { ctx.startActivity(i) } catch (_: Exception) {}
      }
    }

    AsyncFunction("schedule") { o: ScheduleOptions ->
      val id = o.id.uppercase()
      AlarmScheduler.cancelSchedule(ctx, id)
      val trigger = o.fireInSeconds?.let { System.currentTimeMillis() + (it * 1000).toLong() }
        ?: AlarmScheduler.nextTrigger(o.hour, o.minute, o.weekdays)
      val cfg = AlarmConfig(
        id = id, hour = o.hour, minute = o.minute,
        weekdays = if (o.fireInSeconds != null) emptyList() else o.weekdays,
        label = o.label, mission = o.mission, level = o.level.coerceIn(1, 3),
        snoozeMinutes = o.snoozeMinutes, rootId = id, kind = "main", triggerAt = trigger,
        fixed = o.fireInSeconds != null,
        sound = o.sound ?: "",
      )
      AlarmScheduler.arm(ctx, cfg)
      id
    }

    Function("cancel") { id: String -> AlarmScheduler.cancelChain(ctx, id) }

    Function("list") {
      AlarmStore.all(ctx)
        .filter { it.kind == "main" }
        .map { mapOf("id" to it.id, "state" to "scheduled") }
    }

    Function("getPendingMission") { AlarmStore.pending(ctx)?.toMap() }

    // rootId: 미션 화면이 보고 있는 알람 사슬(없으면 가장 최근 것)
    AsyncFunction("extendFollowUp") { seconds: Double, rootId: String? ->
      // 사슬을 지정했는데 없으면(이미 끝냄) 다른 사슬로 넘어가지 않는다
      val p = (if (rootId != null) AlarmStore.pendingFor(ctx, rootId) else AlarmStore.pending(ctx)) ?: return@AsyncFunction null
      val c = AlarmStore.config(ctx, p.followUpId) ?: return@AsyncFunction null
      AlarmScheduler.arm(ctx, c.copy(triggerAt = System.currentTimeMillis() + (seconds * 1000).toLong()))
      // 다시 거는 사이에 미션을 끝냈으면 방금 건 재알람을 거둔다
      if (AlarmStore.pendingFor(ctx, p.rootId)?.followUpId?.equals(p.followUpId, true) != true) {
        AlarmScheduler.disarm(ctx, p.followUpId)
      }
      null
    }

    Function("completeMission") { rootId: String? ->
      val p = (if (rootId != null) AlarmStore.pendingFor(ctx, rootId) else AlarmStore.pending(ctx)) ?: return@Function false
      AlarmScheduler.disarm(ctx, p.followUpId)
      AlarmStore.clearPending(ctx, p.rootId)
      // 이 사슬의 알람이 지금 울리고 있을 때만 멈춘다(다른 알람·타이머는 건드리지 않는다)
      val r = AlarmService.ringing
      if (r != null && (r.rootId.equals(p.rootId, true) || r.id.equals(p.followUpId, true))) {
        try {
          ctx.startService(
            Intent(ctx, AlarmService::class.java)
              .setAction(AlarmService.ACTION_SNOOZE_NONE)
              .putExtra(AlarmScheduler.EXTRA_ID, r.id),
          )
        } catch (_: Exception) {}
      }
      true
    }

    AsyncFunction("compareImages") { a: String, b: String -> ImageCompare.distance(a, b) }
  }
}
