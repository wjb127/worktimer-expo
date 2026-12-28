package kr.codeatlas.filltime.alarm

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

// 알람별 설정 — 리시버·서비스·부팅 후에도 읽을 수 있게 SharedPreferences 에 둔다.
// iOS(FilltimeAlarmModule.swift)의 FTAlarmConfig·FTPending 과 같은 의미.
data class AlarmConfig(
  val id: String,
  val hour: Int,
  val minute: Int,
  val weekdays: List<Int>, // 0=일 … 6=토, 비면 한 번
  val label: String,
  val mission: String, // none | math | typing | shake | photo
  val level: Int,
  val snoozeMinutes: Int,
  val rootId: String, // 재알람·다시 알림이면 처음 알람 id
  val kind: String, // main | followup | snooze
  var triggerAt: Long, // 다음에 울릴 시각(ms)
) {
  val hasMission get() = mission != "none"

  fun toJson(): JSONObject = JSONObject().apply {
    put("id", id); put("hour", hour); put("minute", minute)
    put("weekdays", JSONArray(weekdays)); put("label", label); put("mission", mission)
    put("level", level); put("snoozeMinutes", snoozeMinutes); put("rootId", rootId)
    put("kind", kind); put("triggerAt", triggerAt)
  }

  companion object {
    fun fromJson(o: JSONObject): AlarmConfig {
      val wd = o.optJSONArray("weekdays") ?: JSONArray()
      return AlarmConfig(
        id = o.getString("id"),
        hour = o.optInt("hour"),
        minute = o.optInt("minute"),
        weekdays = (0 until wd.length()).map { wd.getInt(it) },
        label = o.optString("label"),
        mission = o.optString("mission", "none"),
        level = o.optInt("level", 1),
        snoozeMinutes = o.optInt("snoozeMinutes"),
        rootId = o.optString("rootId", o.getString("id")),
        kind = o.optString("kind", "main"),
        triggerAt = o.optLong("triggerAt"),
      )
    }
  }
}

data class PendingMission(
  val rootId: String,
  val followUpId: String,
  val mission: String,
  val level: Int,
  val label: String,
  val createdAt: Double,
) {
  fun toMap(): Map<String, Any> = mapOf(
    "rootId" to rootId, "followUpId" to followUpId, "mission" to mission,
    "level" to level, "label" to label, "createdAt" to createdAt,
  )
}

object AlarmStore {
  private const val PREFS = "filltime.alarm"
  private const val CFG = "cfg:"
  private const val PENDING = "pendingMission"

  private fun prefs(ctx: Context): SharedPreferences =
    ctx.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun save(ctx: Context, c: AlarmConfig) {
    prefs(ctx).edit().putString(CFG + c.id.uppercase(), c.toJson().toString()).commit()
  }

  fun config(ctx: Context, id: String): AlarmConfig? {
    val raw = prefs(ctx).getString(CFG + id.uppercase(), null) ?: return null
    return try { AlarmConfig.fromJson(JSONObject(raw)) } catch (_: Exception) { null }
  }

  fun remove(ctx: Context, id: String) {
    prefs(ctx).edit().remove(CFG + id.uppercase()).commit()
  }

  fun all(ctx: Context): List<AlarmConfig> =
    prefs(ctx).all.entries
      .filter { it.key.startsWith(CFG) }
      .mapNotNull { (it.value as? String)?.let { s -> try { AlarmConfig.fromJson(JSONObject(s)) } catch (_: Exception) { null } } }


  fun pending(ctx: Context): PendingMission? {
    val raw = prefs(ctx).getString(PENDING, null) ?: return null
    return try {
      val o = JSONObject(raw)
      PendingMission(
        o.getString("rootId"), o.getString("followUpId"), o.getString("mission"),
        o.optInt("level", 1), o.optString("label"), o.optDouble("createdAt"),
      )
    } catch (_: Exception) { null }
  }

  fun setPending(ctx: Context, p: PendingMission?) {
    val e = prefs(ctx).edit()
    if (p == null) e.remove(PENDING) else e.putString(
      PENDING,
      JSONObject().apply {
        put("rootId", p.rootId); put("followUpId", p.followUpId); put("mission", p.mission)
        put("level", p.level); put("label", p.label); put("createdAt", p.createdAt)
      }.toString(),
    )
    e.commit()
  }
}
