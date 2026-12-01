import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { Preferences } from '@capacitor/preferences';
import { STORAGE_KEYS } from '@core/storageKeys';

export const OTA_VERSION = '1.0.284';
export const APK_VERSION = '1.0.93';
export const CLOUDFLARE_AUTH_URL = 'https://entersave-auth.admin-a.workers.dev';
export const CLOUDFLARE_ATTENDANCE_URL = 'https://entersave-attendance.admin-a.workers.dev';

// 🔴 [TEST_MODE_WORKER_ONLY] تعطيل الـ Fallback لفايربيس بطلب المستخدم لتجربة الاعتماد الكامل على الووركر
export const ENABLE_FIREBASE_FALLBACK = false;

// 🛡️ خط أمان منفصل للتحديثات الهوائية (OTA) لضمان سحب التحديثات من فايربيس في حال تعطل كلود فلير
export const ENABLE_UPDATE_FIREBASE_FALLBACK = true;

/**
 * مقارنة رقمين بالصيغة X.Y.Z — يعيد true إذا كان A أحدث من B
 */
export const isVerNewer = (a: string, b: string): boolean => {
  const aParts = a.trim().split('.').map(Number);
  const bParts = b.trim().split('.').map(Number);
  for (let i = 0; i < Math.max(aParts.length, bParts.length); i++) {
    const av = aParts[i] || 0;
    const bv = bParts[i] || 0;
    if (av > bv) return true;
    if (av < bv) return false;
  }
  return false;
};

/**
 * دالة جلب إصدار الـ OTA الحقيقي النشط حالياً في الجهاز:
 * 1. إذا كانت هناك حزمة OTA نشطة تم تنزيلها وكانت أحدث من OTA_VERSION — نأخذها.
 * 2. في جميع الحالات الأخرى (builtin أو حزمة قديمة أقل من OTA_VERSION) — نعيد OTA_VERSION.
 * هذا يمنع التنزيل الوهمي عند تثبيت APK جديد يحتوي على كود أحدث من حزمة OTA المحفوظة.
 */
export const getRunningOtaVersion = async (): Promise<string> => {
  if (Capacitor.isNativePlatform()) {
    try {
      const currentBundle = await CapacitorUpdater.current();
      if (currentBundle && currentBundle.bundle) {
        const rawVer = (currentBundle.bundle.version || currentBundle.bundle.id || '').trim();
        // حزمة OTA نشطة تم تنزيلها وتثبيتها مسبقاً
        if (rawVer && rawVer !== 'builtin' && rawVer !== 'public' && rawVer !== 'default') {
          // ✅ إذا كانت الحزمة النشطة أحدث من OTA_VERSION المدمج في الـ APK → نأخذها
          // ❌ إذا كانت الحزمة النشطة أقدم من OTA_VERSION → نتجاهلها ونعيد OTA_VERSION
          //    (هذا يحدث عند تثبيت APK جديد فوق القديم ولا تزال حزمة OTA القديمة محفوظة)
          if (isVerNewer(rawVer, OTA_VERSION)) {
            return rawVer;
          }
          return OTA_VERSION;
        }
      }
    } catch (e) {}
  }

  // الحزمة المدمجة داخل الـ APK
  return OTA_VERSION;
};


/**
 * دالة حفظ إصدار الـ OTA في التخزين الدائم للهاتف (SharedPreferences + localStorage)
 */
export const setRunningOtaVersion = async (version: string): Promise<void> => {
  const cleanVer = version.trim();
  localStorage.setItem(STORAGE_KEYS.PREFS.OTA_INSTALLED_VERSION, cleanVer);
  try {
    await Preferences.set({ key: STORAGE_KEYS.PREFS.OTA_ACTIVE_VERSION, value: cleanVer });
  } catch (e) {}
};

/**
 * التحقق من أن نص إصدار الـ APK يمثل رقم إصدار أصلي حقيقي (وليس UNKNOWN أو web أو فارغ)
 */
export const isValidNativeApkVersion = (ver?: string | null): boolean => {
  if (!ver) return false;
  const clean = String(ver).trim();
  if (!clean || clean === 'UNKNOWN' || clean.toLowerCase() === 'web') {
    return false;
  }
  return /^\d+(?:\.\d+)+$/.test(clean);
};

/**
 * دالة جلب إصدار الـ APK الحقيقي المعزول من نظام الهواتف مباشرة.
 * ⚠️ هذه الدالة لا تعتمد على أي قيمة محفوظة أو ثابت في الكود.
 * المصادر: Android PackageManager عبر App.getInfo() مع احتياطي مستقل عبر CapacitorUpdater.current().native.
 * هذا يمنع تماماً أي رفع وهمي للإصدار عند تحديثات OTA أو ضياعه بسبب فشل مؤقت لجسر واحد.
 */
export const getNativeApkVersion = async (): Promise<string> => {
  if (!Capacitor.isNativePlatform()) {
    return "web";
  }

  // محاولة 3 مرات عبر مصدرين أصليين مستقلين (App.getInfo ثم CapacitorUpdater.current().native)
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const info = await App.getInfo();
      if (info && isValidNativeApkVersion(info.version)) {
        const realNativeVer = info.version.trim();
        console.log(`[APK Version] ✅ Native version from PackageManager: ${realNativeVer} (attempt ${attempt})`);
        return realNativeVer;
      }
    } catch (e) {
      console.warn(`[APK Version] ⚠️ App.getInfo attempt ${attempt}/3 failed:`, e);
    }

    try {
      const currentBundle = await CapacitorUpdater.current();
      const nativeVer = currentBundle?.native;
      if (isValidNativeApkVersion(nativeVer)) {
        const cleanNativeVer = String(nativeVer).trim();
        console.log(`[APK Version] ✅ Native version from CapacitorUpdater.native: ${cleanNativeVer} (attempt ${attempt})`);
        return cleanNativeVer;
      }
    } catch (e) {
      console.warn(`[APK Version] ⚠️ CapacitorUpdater.current attempt ${attempt}/3 failed:`, e);
    }

    if (attempt < 3) {
      await new Promise(resolve => setTimeout(resolve, 500 * attempt));
    }
  }

  // جميع المحاولات فشلت — نُرجع UNKNOWN بدل أي قيمة محفوظة قد تكون وهمية
  console.error("[APK Version] ❌ All 3 attempts failed on both native bridges. Reporting UNKNOWN.");
  return "UNKNOWN";
};

/**
 * جلب رقم البناء الداخلي (Android versionCode) المباشر من PackageManager للتحقق المزدوج.
 */
export const getNativeApkBuild = async (): Promise<string | null> => {
  if (!Capacitor.isNativePlatform()) {
    return null;
  }
  try {
    const info = await App.getInfo();
    const buildStr = info?.build ? String(info.build).trim() : '';
    return /^\d+$/.test(buildStr) ? buildStr : null;
  } catch {
    return null;
  }
};

// ── أدوار المستخدمين ──────────────────────────────────────────────────────────
// جميع الأدوار ذات صلاحية الإشراف والإدارة
export const SUPERVISOR_ROLES = ['مراقب', 'مسؤول', 'مشرف', 'Admin', 'Owner', 'manager'] as const;

// الأدوار الإدارية العليا فقط (Admin وما فوق)
export const ADMIN_ROLES = ['Admin'] as const;

// نوع TypeScript مستنتج من الثوابت
export type SupervisorRole = typeof SUPERVISOR_ROLES[number];
export type AdminRole = typeof ADMIN_ROLES[number];

// دوال مساعدة للتحقق من الصلاحيات
export const isSupervisor = (jobTitle: string): boolean =>
  (SUPERVISOR_ROLES as readonly string[]).includes(jobTitle);

export const isAdmin = (jobTitle: string): boolean =>
  (ADMIN_ROLES as readonly string[]).includes(jobTitle);

// ── الوظائف الفرعية والمهن الرئيسية ──────────────────────────────────────────────
export const MAINTENANCE_SUB_JOBS = [
  'ميكانيك',
  'كهربائي',
  'بنشر',
  'سمكري',
  'ملحم',
  'حداد',
  'صيانة دورية'
] as const;

export const DRIVER_SUB_JOBS = [
  'سائق قلاب',
  'سائق بوكلين',
  'سائق شيول',
  'سائق بلدوزر',
  'سائق رصاصه',
  'سائق قريدر',
  'سائق لوبد',
  'سائق وايت',
  'سائق باص'
] as const;

export const SUB_JOB_OPTIONS: string[] = [
  ...DRIVER_SUB_JOBS,
  ...MAINTENANCE_SUB_JOBS,
  'مراقب',
  'سيفتي',
  'حارس',
  'مهندس كميات',
  'مساح',
  'مسؤول مخزن',
  'مشتريات',
  'كاتب',
  'عامل'
];

/**
 * دالة استنتاج المهنة الرئيسية (job_title) بناءً على الوظيفة الفرعية (sub_job)
 */
export const getPrimaryJobTitle = (subJob: string): string => {
  if (!subJob) return '';
  const clean = subJob.trim();
  if (clean === 'غير محدد' || clean === 'غير محدد حالياً' || clean === 'غير محدد حاليا') {
    return 'غير محدد';
  }
  if ((DRIVER_SUB_JOBS as readonly string[]).includes(clean)) {
    return 'سائق';
  }
  if ((MAINTENANCE_SUB_JOBS as readonly string[]).includes(clean)) {
    return 'صيانة';
  }
  if (clean === 'مهندس كميات') {
    return 'مراقب';
  }
  if (clean === 'مساح') {
    return 'مساح';
  }
  return clean;
};
// القيمة المعيارية الموحدة للموظف بدون معدة
export const NO_MACHINE_VALUE = '';

/**
 * فحص معياري لخلو المعدة (يدعم الفراغ والنص المعياري 'لا يوجد معدة')
 */
export const isNoMachine = (val?: string | null): boolean => {
  if (!val) return true;
  const clean = String(val).trim();
  return !clean || clean === NO_MACHINE_VALUE || clean === 'لا يوجد معدة' || clean === 'لا توجد معدة' || clean === '---' || clean === 'لا يوجد';
};

export const MIN_SUPPORTED_CHROME_MAJOR = 66;
export const MIN_RECOMMENDED_CHROME_MAJOR = 80;

export interface WebViewInfo {
  version: string;
  major: number | null;
  isLegacyCritical: boolean;
  isOutdated: boolean;
}

/**
 * استخراج إصدار محرك Chrome / Android System WebView من navigator.userAgent لتوثيقه وتنبيه الأجهزة القديمة بلطف.
 */
export const getWebViewInfo = (ua: string = typeof navigator !== 'undefined' ? navigator.userAgent : ''): WebViewInfo => {
  const match = String(ua || '').match(/\b(?:Chrome|CriOS)\/(\d+(?:\.\d+)*)/i);
  if (!match || !match[1]) {
    return { version: '', major: null, isLegacyCritical: false, isOutdated: false };
  }
  const version = match[1];
  const majorNum = parseInt(version.split('.')[0], 10);
  const major = Number.isFinite(majorNum) ? majorNum : null;
  return {
    version,
    major,
    isLegacyCritical: major !== null && major < MIN_SUPPORTED_CHROME_MAJOR,
    isOutdated: major !== null && major < MIN_RECOMMENDED_CHROME_MAJOR,
  };
};
