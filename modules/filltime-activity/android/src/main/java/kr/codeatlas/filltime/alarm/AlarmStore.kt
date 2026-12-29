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
  val fixed: Boolean = false, // 시험 알람처럼 절대 시각 고정(시간대가 바뀌어도 다시 계산하지 않는다)
  val sound: String = "", // 알람음(res/raw 이름, 예: ft_sunny). 비면 시스템 알람음
) {
  val hasMission get() = mission != "none"

  fun toJson(): JSONObject = JSONObject().apply {
    put("id", id); put("hour", hour); put("minute", minute)
    put("weekdays", JSONArray(weekdays)); put("label", label); put("mission", mission)
    put("level", level); put("snoozeMinutes", snoozeMinutes); put("rootId", rootId)
    put("kind", kind); put("triggerAt", triggerAt); put("fixed", fixed); put("sound", sound)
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
        fixed = o.optBoolean("fixed", false),
        sound = o.optString("sound", ""),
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
  private const val PENDING = "pendingMission" // 예전 단일 슬롯(읽기만, 옮긴 뒤 지운다)
  private const val PENDINGS = "pendingMissions" // 알람 사슬(rootId)마다 하나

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


  private fun parsePending(o: JSONObject) = PendingMission(
    o.getString("rootId"), o.getString("followUpId"), o.getString("mission"),
    o.optInt("level", 1), o.optString("label"), o.optDouble("createdAt"),
  )

  private fun pendingJson(p: PendingMission) = JSONObject().apply {
    put("rootId", p.rootId); put("followUpId", p.followUpId); put("mission", p.mission)
    put("level", p.level); put("label", p.label); put("createdAt", p.createdAt)
  }

  // 미션을 안 끝낸 알람 사슬 전부
  // 서비스(메인 스레드)와 JS 모듈 스레드가 동시에 읽고 고친다 → 한 잠금으로 묶는다
  @Synchronized
  fun pendingAll(ctx: Context): List<PendingMission> {
    val p = prefs(ctx)
    val out = mutableListOf<PendingMission>()
    p.getString(PENDINGS, null)?.let { raw ->
      try {
        val arr = JSONArray(raw)
        for (i in 0 until arr.length()) out.add(parsePending(arr.getJSONObject(i)))
      } catch (_: Exception) {}
    }
    // 예전 버전이 남긴 단일 슬롯을 옮긴다
    p.getString(PENDING, null)?.let { raw ->
      try {
        val old = parsePending(JSONObject(raw))
        if (out.none { it.rootId.equals(old.rootId, true) }) out.add(old)
      } catch (_: Exception) {}
      writeAll(ctx, out)
      p.edit().remove(PENDING).commit()
    }
    return out
  }

  @Synchronized
  private fun writeAll(ctx: Context, list: List<PendingMission>) {
    val arr = JSONArray()
    list.forEach { arr.put(pendingJson(it)) }
    prefs(ctx).edit().putString(PENDINGS, arr.toString()).commit()
  }

  // 앱이 띄울 미션 — 가장 최근 것
  fun pending(ctx: Context): PendingMission? = pendingAll(ctx).maxByOrNull { it.createdAt }

  fun pendingFor(ctx: Context, rootId: String): PendingMission? =
    pendingAll(ctx).firstOrNull { it.rootId.equals(rootId, true) }

  // 같은 사슬이면 바꾸고, 아니면 더한다
  @Synchronized
  fun setPending(ctx: Context, p: PendingMission) {
    writeAll(ctx, pendingAll(ctx).filterNot { it.rootId.equals(p.rootId, true) } + p)
  }

  @Synchronized
  fun clearPending(ctx: Context, rootId: String) {
    writeAll(ctx, pendingAll(ctx).filterNot { it.rootId.equals(rootId, true) })
  }
}
