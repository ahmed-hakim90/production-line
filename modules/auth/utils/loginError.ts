type LoginErrorDetails = {
  code?: unknown;
  message?: unknown;
};

export function getLoginErrorMessage(error: unknown): string {
  const details: LoginErrorDetails =
    typeof error === 'object' && error !== null ? error : {};
  const code = typeof details.code === 'string' ? details.code : '';
  const message = typeof details.message === 'string' ? details.message : '';

  if (message === 'Firebase not configured') {
    return 'إعدادات Firebase غير مكتملة. تحقق من متغيرات VITE_FIREBASE_* في إعدادات النشر.';
  }

  switch (code) {
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'البريد الإلكتروني أو كلمة المرور غير صحيحة';
    case 'auth/too-many-requests':
      return 'تم تجاوز عدد المحاولات. حاول لاحقاً.';
    case 'auth/network-request-failed':
      return 'تعذر الاتصال بـ Firebase. تحقق من اتصال الإنترنت وحاول مجدداً.';
    case 'auth/unauthorized-domain':
      return 'هذا النطاق غير مصرح به في Firebase Authentication. أضفه إلى قائمة النطاقات المصرح بها.';
    case 'auth/operation-not-allowed':
      return 'تسجيل الدخول بالبريد وكلمة المرور غير مفعّل في Firebase Authentication.';
    case 'auth/invalid-api-key':
    case 'auth/app-not-authorized':
      return 'إعدادات Firebase لا تطابق المشروع أو النطاق الحالي. راجع إعدادات التطبيق في Firebase.';
    case 'auth/user-disabled':
      return 'تم تعطيل هذا الحساب. تواصل مع مسؤول النظام.';
    case 'auth/invalid-email':
      return 'صيغة البريد الإلكتروني غير صحيحة.';
    default:
      return code ? `فشل تسجيل الدخول (رمز Firebase: ${code})` : 'فشل تسجيل الدخول';
  }
}
