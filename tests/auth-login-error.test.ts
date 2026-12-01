import assert from 'node:assert/strict';
import test from 'node:test';
import { getLoginErrorMessage } from '../modules/auth/utils/loginError';

test('login errors explain common Firebase configuration and connection failures', () => {
  assert.match(
    getLoginErrorMessage(new Error('Firebase not configured')),
    /VITE_FIREBASE_/,
  );
  assert.match(
    getLoginErrorMessage({ code: 'auth/unauthorized-domain' }),
    /النطاق غير مصرح به/,
  );
  assert.match(
    getLoginErrorMessage({ code: 'auth/network-request-failed' }),
    /تعذر الاتصال بـ Firebase/,
  );
});

test('login errors preserve credential guidance and expose unknown Firebase codes', () => {
  assert.equal(
    getLoginErrorMessage({ code: 'auth/invalid-credential' }),
    'البريد الإلكتروني أو كلمة المرور غير صحيحة',
  );
  assert.equal(
    getLoginErrorMessage({ code: 'auth/some-new-code' }),
    'فشل تسجيل الدخول (رمز Firebase: auth/some-new-code)',
  );
});
