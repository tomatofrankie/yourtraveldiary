import { useEffect, useState } from 'react';
import { Plane, Eye, EyeOff, Lock, Mail, UserPlus, LogIn, ArrowLeft } from 'lucide-react';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  setPersistence,
} from 'firebase/auth';
import { auth } from '../utils/firebase';
import { useTranslation } from '../utils/i18n';
import { ThemeIconButton } from './ThemeToggle';
import {
  createAccountWithIdentifier,
  sendPasswordResetForIdentifier,
  signInWithIdentifier,
} from '../utils/authHelpers';

interface LoginPageProps {
  onLogin: () => void;
  onBack?: () => void;
  initialMode?: 'login' | 'signup';
}

export function isAuthenticated(): boolean {
  return !!auth.currentUser;
}

export async function logout(): Promise<void> {
  await auth.signOut();
}

export function LoginPage({ onLogin, onBack, initialMode = 'login' }: LoginPageProps) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [status, setStatus] = useState<{ type: 'error' | 'success'; message: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [shaking, setShaking] = useState(false);

  useEffect(() => {
    setMode(initialMode);
    setStatus(null);
  }, [initialMode]);

  const triggerError = (message: string) => {
    setStatus({ type: 'error', message });
    setShaking(true);
    setTimeout(() => setShaking(false), 500);
  };

  const triggerSuccess = (message: string) => {
    setStatus({ type: 'success', message });
  };

  const getFirebaseErrorMessage = (code: string) => {
    switch (code) {
      case 'auth/missing-identifier':
        return 'Please enter your email or username first.';
      case 'auth/email-already-in-use':
        return 'This email is already registered.';
      case 'auth/username-already-in-use':
        return 'This username is already taken.';
      case 'auth/invalid-username':
        return 'Please enter a valid username (3-20 letters, numbers, dot, underscore, or hyphen).';
      case 'auth/invalid-email':
        return 'Please enter a valid email address.';
      case 'auth/weak-password':
        return 'Password is too short. Firebase requires at least 6 characters.';
      case 'auth/no-email-linked':
        return 'This account was created with a username and does not have a real email address linked for password resets. Please create an account with an email address or contact support.';
      case 'auth/invalid-credential':
      case 'auth/user-not-found':
      case 'auth/wrong-password':
        return 'Incorrect email/username or password.';
      case 'auth/too-many-requests':
        return 'Too many attempts. Please try again later.';
      case 'auth/network-request-failed':
        return 'Network error. Please check your internet connection and try again.';
      case 'auth/operation-not-allowed':
      case 'auth/configuration-not-found':
        return 'Email/Password sign-in is not enabled in Firebase. Please go to Firebase Console → Authentication → Sign-in method → enable Email/Password.';
      default:
        return code ? `Authentication failed: ${code}` : 'Something went wrong. Please try again.';
    }
  };

  const applyPersistence = async () => {
    await setPersistence(
      auth,
      rememberMe ? browserLocalPersistence : browserSessionPersistence
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus(null);
    setLoading(true);

    try {
      await applyPersistence();

      if (mode === 'signup') {
        if (password !== confirmPassword) {
          triggerError('Passwords do not match.');
          setLoading(false);
          return;
        }
        await createAccountWithIdentifier(identifier.trim(), password);
      } else {
        await signInWithIdentifier(identifier.trim(), password);
      }

      onLogin();
    } catch (err: any) {
      console.error('Firebase auth error:', err);
      triggerError(getFirebaseErrorMessage(err?.code || err?.message || ''));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!identifier.trim()) {
      triggerError('Please enter your email or username to reset your password.');
      return;
    }

    setStatus(null);
    setLoading(true);

    try {
      await sendPasswordResetForIdentifier(identifier.trim());
      triggerSuccess('Password reset email sent. Please check your inbox.');
    } catch (err: any) {
      console.error('Forgot password error:', err);
      triggerError(getFirebaseErrorMessage(err?.code || err?.message || ''));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen bg-gradient-to-br from-purple-50 via-white to-purple-100 dark:from-[#141f3a] dark:via-[#0e1730] dark:to-[#241d4d] flex items-center justify-center p-4">
      <div className="absolute top-4 right-4 z-10">
        <ThemeIconButton />
      </div>
      {/* Background decorations */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-10 left-10 w-20 h-20 bg-purple-200 dark:bg-[#3a2f78] rounded-full opacity-30 animate-pulse" />
        <div className="absolute top-1/4 right-10 w-16 h-16 bg-purple-300 dark:bg-[#3a2f78] rounded-full opacity-20 animate-pulse" style={{ animationDelay: '1s' }} />
        <div className="absolute bottom-1/4 left-1/4 w-24 h-24 bg-purple-100 dark:bg-[#2e2560] rounded-full opacity-40 animate-pulse" style={{ animationDelay: '2s' }} />
        <div className="absolute bottom-10 right-1/4 w-12 h-12 bg-purple-200 dark:bg-[#3a2f78] rounded-full opacity-30 animate-pulse" style={{ animationDelay: '0.5s' }} />
      </div>

      <div className={`w-full max-w-sm ${shaking ? 'animate-shake' : ''}`}>
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="mb-6 inline-flex items-center gap-1.5 rounded-full bg-white/80 dark:bg-[#1a2748]/80 px-3 py-2 text-sm font-medium text-purple-700 dark:text-purple-300 shadow-sm border border-purple-100 dark:border-purple-400/25 hover:bg-white dark:hover:bg-[#1a2748] hover:text-purple-800 dark:hover:text-purple-200 focus:outline-none focus:ring-2 focus:ring-purple-400 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            {t('Back to home')}
          </button>
        )}

        {/* Logo & Title */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-20 h-20 bg-gradient-to-br from-purple-300 to-purple-500 rounded-2xl shadow-lg mb-4">
            <Plane className="w-10 h-10 text-white" />
          </div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-[#eef2ff]">Your Travel Diary</h1>
          <p className="text-sm text-gray-500 dark:text-[#97a6c9] mt-1">
            {mode === 'login' ? 'Sign in with your email or username' : 'Create an account with email or username'}
          </p>
        </div>

        {/* Login Form */}
        <form onSubmit={handleSubmit} className="bg-white dark:bg-[#1a2748] rounded-2xl shadow-xl p-6 space-y-5 border border-purple-100 dark:border-purple-400/25">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-[#d3dbf0] mb-2">
              <Mail className="w-4 h-4 inline mr-1" />
              Email or Username
            </label>
            <input
              type="text"
              value={identifier}
              onChange={(e) => {
                setIdentifier(e.target.value);
                setStatus(null);
              }}
              placeholder="Enter your email or username"
              className={`w-full px-4 py-3 border rounded-xl focus:ring-2 focus:ring-purple-400 focus:border-transparent transition-colors ${
                status?.type === 'error' ? 'border-red-300 dark:border-red-400/50 bg-red-50 dark:bg-red-500/10' : 'border-gray-300 dark:border-[#3a4f7d]'
              }`}
              autoFocus
              autoComplete={mode === 'login' ? 'username' : 'username'}
              required
            />
            {mode === 'signup' && (
              <p className="mt-2 text-xs text-gray-500 dark:text-[#97a6c9]">
                You can sign up with either a real email address or a unique username.
              </p>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-[#d3dbf0] mb-2">
              <Lock className="w-4 h-4 inline mr-1" />
              Password
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setStatus(null);
                }}
                placeholder={mode === 'login' ? 'Enter your password' : 'Create a password'}
                className={`w-full px-4 py-3 border rounded-xl focus:ring-2 focus:ring-purple-400 focus:border-transparent transition-colors pr-12 ${
                  status?.type === 'error' ? 'border-red-300 dark:border-red-400/50 bg-red-50 dark:bg-red-500/10' : 'border-gray-300 dark:border-[#3a4f7d]'
                }`}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 dark:text-[#7e8fb8] hover:text-gray-600 dark:hover:text-[#b4c0de] transition-colors"
              >
                {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {mode === 'signup' && (
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-[#d3dbf0] mb-2">
                <Lock className="w-4 h-4 inline mr-1" />
                Confirm Password
              </label>
              <div className="relative">
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    setStatus(null);
                  }}
                  placeholder="Confirm your password"
                  className={`w-full px-4 py-3 border rounded-xl focus:ring-2 focus:ring-purple-400 focus:border-transparent transition-colors pr-12 ${
                    status?.type === 'error' ? 'border-red-300 dark:border-red-400/50 bg-red-50 dark:bg-red-500/10' : 'border-gray-300 dark:border-[#3a4f7d]'
                  }`}
                  autoComplete="new-password"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 dark:text-[#7e8fb8] hover:text-gray-600 dark:hover:text-[#b4c0de] transition-colors"
                >
                  {showConfirmPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>
          )}

          {status && (
            <p
              className={`text-sm flex items-center gap-1 ${
                status.type === 'success' ? 'text-green-600 dark:text-green-300' : 'text-red-600 dark:text-red-300'
              }`}
            >
              <span>{status.type === 'success' ? '✅' : '⚠️'}</span> {status.message}
            </p>
          )}

          {/* Remember Me */}
          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              id="rememberMe"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              className="w-4 h-4 rounded border-gray-300 dark:border-[#3a4f7d] text-purple-500 dark:text-purple-300 focus:ring-purple-400 cursor-pointer"
            />
            <label htmlFor="rememberMe" className="text-sm text-gray-600 dark:text-[#b4c0de] cursor-pointer select-none">
              Remember me on this device
            </label>
          </div>

          {mode === 'login' && (
            <div className="text-right">
              <button
                type="button"
                onClick={handleForgotPassword}
                disabled={loading}
                className="text-sm font-medium text-purple-600 dark:text-purple-300 hover:text-purple-700 dark:hover:text-purple-300 disabled:opacity-50"
              >
                Forgot password?
              </button>
            </div>
          )}

          {/* Login Button */}
          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 bg-gradient-to-r from-purple-400 to-purple-500 text-white font-semibold rounded-xl hover:from-purple-500 hover:to-purple-600 transition-all shadow-md hover:shadow-lg active:scale-[0.98] disabled:opacity-60"
          >
            {loading ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Create Account'}
          </button>

          <button
            type="button"
            onClick={() => {
              setMode(mode === 'login' ? 'signup' : 'login');
              setStatus(null);
              setIdentifier('');
              setPassword('');
              setConfirmPassword('');
            }}
            className="w-full flex items-center justify-center gap-2 py-2 text-sm text-purple-600 dark:text-purple-300 hover:text-purple-700 dark:hover:text-purple-300"
          >
            {mode === 'login' ? <UserPlus className="w-4 h-4" /> : <LogIn className="w-4 h-4" />}
            {mode === 'login' ? 'Create new account' : 'Back to sign in'}
          </button>
        </form>

        {/* Footer */}
        <p className="text-center text-xs text-gray-400 dark:text-[#7e8fb8] mt-6">
          ✈️ Plan your trips, track expenses, share memories
        </p>
      </div>

      {/* Shake animation style */}
      <style>{`
        @keyframes shake {
          0%, 100% { transform: translateX(0); }
          10%, 30%, 50%, 70%, 90% { transform: translateX(-4px); }
          20%, 40%, 60%, 80% { transform: translateX(4px); }
        }
        .animate-shake {
          animation: shake 0.5s ease-in-out;
        }
      `}</style>
    </div>
  );
}
