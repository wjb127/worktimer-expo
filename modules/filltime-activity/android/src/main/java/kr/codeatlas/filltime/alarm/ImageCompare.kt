package kr.codeatlas.filltime.alarm

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri

// 사진 미션 — 두 사진이 같은 장소인지 대략 잰다(0=같음, 1=전혀 다름). 실패면 -1.
// iOS 는 Vision 특징 거리를 쓰고, Android 는 색 분포(HSV 히스토그램) + 밝기 구조(dHash)를 반씩 섞는다.
// 값의 눈금이 iOS 와 달라 JS 의 판정 기준도 플랫폼별로 따로 둔다.
object ImageCompare {
  private fun path(s: String): String = if (s.startsWith("file://")) Uri.parse(s).path ?: s else s

  private fun exifRotation(p: String): Float = try {
    when (ExifInterface(p).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
      ExifInterface.ORIENTATION_ROTATE_90 -> 90f
      ExifInterface.ORIENTATION_ROTATE_180 -> 180f
      ExifInterface.ORIENTATION_ROTATE_270 -> 270f
      else -> 0f
    }
  } catch (_: Exception) {
    0f
  }

  private fun load(p: String, size: Int): Bitmap? {
    val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(p, opts)
    if (opts.outWidth <= 0) return null
    var sample = 1
    while (opts.outWidth / (sample * 2) >= 256 && opts.outHeight / (sample * 2) >= 256) sample *= 2
    val bm = BitmapFactory.decodeFile(p, BitmapFactory.Options().apply { inSampleSize = sample }) ?: return null
    val deg = exifRotation(p)
    val oriented = if (deg != 0f) {
      val m = Matrix().apply { postRotate(deg) }
      val rotated = Bitmap.createBitmap(bm, 0, 0, bm.width, bm.height, m, true)
      if (rotated !== bm) bm.recycle()
      rotated
    } else bm
    val scaled = Bitmap.createScaledBitmap(oriented, size, size, true)
    if (scaled !== oriented) oriented.recycle()
    return scaled
  }

  private fun histogram(b: Bitmap): FloatArray {
    val h = FloatArray(8 * 3 * 3)
    val hsv = FloatArray(3)
    for (y in 0 until b.height) for (x in 0 until b.width) {
      Color.colorToHSV(b.getPixel(x, y), hsv)
      val hi = ((hsv[0] / 360f) * 8).toInt().coerceIn(0, 7)
      val si = (hsv[1] * 3).toInt().coerceIn(0, 2)
      val vi = (hsv[2] * 3).toInt().coerceIn(0, 2)
      h[hi * 9 + si * 3 + vi] += 1f
    }
    val n = (b.width * b.height).toFloat()
    for (i in h.indices) h[i] /= n
    return h
  }

  private fun dHash(b: Bitmap): Long {
    val s = Bitmap.createScaledBitmap(b, 9, 8, true)
    try {
      var bits = 0L
      var i = 0
      for (y in 0 until 8) for (x in 0 until 8) {
        fun lum(c: Int) = Color.red(c) * 0.299 + Color.green(c) * 0.587 + Color.blue(c) * 0.114
        if (lum(s.getPixel(x, y)) > lum(s.getPixel(x + 1, y))) bits = bits or (1L shl i)
        i++
      }
      return bits
    } finally {
      if (s !== b) s.recycle()
    }
  }

  fun distance(a: String, b: String): Double {
    var ba: Bitmap? = null
    var bb: Bitmap? = null
    return try {
      ba = load(path(a), 64) ?: return -1.0
      bb = load(path(b), 64) ?: return -1.0
      val ha = histogram(ba); val hb = histogram(bb)
      var inter = 0f
      for (i in ha.indices) inter += minOf(ha[i], hb[i])
      val ham = java.lang.Long.bitCount(dHash(ba) xor dHash(bb))
      0.5 * (1.0 - inter) + 0.5 * (ham / 64.0)
    } catch (_: Exception) {
      -1.0
    } finally {
      ba?.recycle()
      bb?.recycle()
    }
  }
}
