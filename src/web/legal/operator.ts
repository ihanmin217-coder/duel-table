/**
 * 이용약관·개인정보처리방침에 들어가는 운영자 정보. 사용자(운영자)가 정해 주는 값입니다.
 * 약관 내용을 바꾸면 TERMS_VERSION도 바꿔야 합니다. 그러면 기존 회원에게 다시 동의를 받습니다.
 */
export const OPERATOR = {
  /** 운영자 (개인 운영이면 이름 또는 활동명) */
  name: '이한민',
  /** 문의·개인정보 관련 연락 이메일 */
  email: 'leehm_0110@naver.com',
  /** 개인정보 보호책임자 (개인 운영이면 운영자 본인) */
  privacyOfficer: '이한민 (운영자)',
};

export const SITE_NAME = '룰-하우스(Rule-House)';
export const SITE_URL = 'https://rule-house.netlify.app';

/** 약관·개인정보처리방침 시행일. 동의 기록에 이 값이 남습니다 */
export const TERMS_VERSION = '2026-12-19';
export const TERMS_EFFECTIVE = '2026년 12월 19일';
