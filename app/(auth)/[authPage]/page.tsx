import Link from 'next/link';
import { notFound } from 'next/navigation';
import { signIn, signUp, verifyMfa } from '@/lib/auth-actions';
import { requireUser } from '@/lib/supabase/server';
import { MfaEnroll } from '@/components/mfa-enroll';
import { Policy } from './policy';

export default async function AuthPage({ params, searchParams }: { params: Promise<{authPage:string}>; searchParams: Promise<{message?:string}> }) {
  const { authPage } = await params;
  const { message } = await searchParams;
  if (authPage==='terms'||authPage==='privacy') return <Policy privacy={authPage==='privacy'}/>;
  if (!['login','signup','mfa'].includes(authPage)) notFound();
  const isSignup = authPage === 'signup';
  if (authPage === 'mfa') {
    const { client, user } = await requireUser();
    const { data: profile } = await client.from('profiles').select('role').eq('id',user.id).maybeSingle();
    if (profile?.role !== 'ADMIN') return <div className="panel form-page"><h1>관리자 권한이 필요합니다</h1><Link href="/">홈으로</Link></div>;
    const { data } = await client.auth.mfa.listFactors();
    const factor = data?.totp[0];
    return <div className="panel form-page"><h1>관리자 MFA</h1>{message && <p role="alert">{message}</p>}{factor ?
      <form action={verifyMfa}><input type="hidden" name="factor" value={factor.id}/><label>인증 코드<input required name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}"/></label><button>인증</button></form> : <MfaEnroll />}</div>;
  }
  return <div className="panel form-page"><h1>{isSignup ? '회원가입' : '로그인'}</h1>{message && <p role="status">{message}</p>}
    <form action={isSignup ? signUp : signIn}>
      {isSignup && <label>닉네임<input name="nickname" maxLength={30} required autoComplete="nickname"/></label>}
      <label>이메일<input name="email" type="email" autoComplete="email" required/></label>
      <label>비밀번호<input name="password" type="password" minLength={8} autoComplete={isSignup ? 'new-password' : 'current-password'} required/></label>
      {isSignup && <fieldset><legend>가입 확인 및 동의</legend>
        <label className="check"><input name="age" type="checkbox" required/>만 14세 이상입니다</label>
        <label className="check"><input name="terms" type="checkbox" required/><Link href="/terms">이용약관</Link> 동의 (필수)</label>
        <label className="check"><input name="privacy" type="checkbox" required/><Link href="/privacy">개인정보 처리방침</Link> 동의 (필수)</label>
        <label className="check"><input name="marketing" type="checkbox"/>마케팅 수신 동의 (선택)</label>
      </fieldset>}
      <button>{isSignup ? '인증 이메일 보내기' : '로그인'}</button>
    </form><p><Link href={isSignup ? '/login' : '/signup'}>{isSignup ? '로그인' : '이메일로 회원가입'}</Link></p></div>;
}

