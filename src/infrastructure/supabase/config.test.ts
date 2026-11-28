import { describe, expect, it } from 'vitest';
import { SupabaseConfigError, readSupabaseConfig } from './config';

describe('readSupabaseConfig', () => {
  it('両方あれば設定を返す（前後の空白は除く）', () => {
    expect(readSupabaseConfig({ VITE_SUPABASE_URL: ' https://x.supabase.co ', VITE_SUPABASE_ANON_KEY: 'key' })).toEqual({
      url: 'https://x.supabase.co',
      anonKey: 'key',
    });
  });

  it('両方なし・両方空文字ならローカルモード（null）', () => {
    expect(readSupabaseConfig({})).toBeNull();
    expect(readSupabaseConfig({ VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' })).toBeNull();
    expect(readSupabaseConfig({ VITE_SUPABASE_URL: '  ', VITE_SUPABASE_ANON_KEY: undefined })).toBeNull();
  });

  it('片方だけならエラー', () => {
    expect(() => readSupabaseConfig({ VITE_SUPABASE_URL: 'https://x.supabase.co' })).toThrow(SupabaseConfigError);
    expect(() => readSupabaseConfig({ VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: 'key' })).toThrow(
      SupabaseConfigError,
    );
  });
});
