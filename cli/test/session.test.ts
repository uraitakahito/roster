// AI の CLI の会話を環境変数から読む所（session.ts。AI-82）。
import { describe, expect, test } from 'vitest';
import { currentSession, currentSessionRef, insideCli, sessionRef, SESSION_TYPES } from '../src/session.ts';

describe('打った会話（currentSession）', () => {
  test('Claude Code は CLAUDE_CODE_SESSION_ID、Codex CLI は CODEX_THREAD_ID で読む。どちらも無い・空なら undefined', () => {
    expect(currentSession({ CLAUDE_CODE_SESSION_ID: 's-1' })).toEqual({ cli: 'claude', id: 's-1' });
    expect(currentSession({ CODEX_THREAD_ID: 't-1' })).toEqual({ cli: 'codex', id: 't-1' });
    expect(currentSession({})).toBeUndefined();
    expect(currentSession({ CLAUDE_CODE_SESSION_ID: '', CODEX_THREAD_ID: '' })).toBeUndefined();
  });

  test('2 つとも在れば Claude Code（今までの読みを変えない）。Claude Code の物が空なら Codex CLI', () => {
    expect(currentSession({ CLAUDE_CODE_SESSION_ID: 's-1', CODEX_THREAD_ID: 't-1' })).toEqual({ cli: 'claude', id: 's-1' });
    expect(currentSession({ CLAUDE_CODE_SESSION_ID: '', CODEX_THREAD_ID: 't-1' })).toEqual({ cli: 'codex', id: 't-1' });
  });

  test('鍵の付随する id は、CLI ごとの種類を頭に付ける', () => {
    expect(sessionRef({ cli: 'claude', id: 's-1' })).toBe('claude.session:s-1');
    expect(sessionRef({ cli: 'codex', id: 't-1' })).toBe('codex.session:t-1');
    expect(SESSION_TYPES).toEqual(['claude.session', 'codex.session']);
    expect(currentSessionRef({ CODEX_THREAD_ID: 't-1' })).toBe('codex.session:t-1');
    expect(currentSessionRef({})).toBeUndefined();
  });
});

describe('AI の CLI の中か（insideCli）', () => {
  test('Claude Code は CLAUDECODE、Codex CLI は CODEX_THREAD_ID。空の字は無い物とみなす', () => {
    expect(insideCli({ CLAUDECODE: '1' })).toBe('claude');
    expect(insideCli({ CODEX_THREAD_ID: 't-1' })).toBe('codex');
    expect(insideCli({ CLAUDECODE: '1', CODEX_THREAD_ID: 't-1' })).toBe('claude');
    expect(insideCli({})).toBeUndefined();
    expect(insideCli({ CLAUDECODE: '', CODEX_THREAD_ID: '' })).toBeUndefined();
    // 会話の id だけでは、Claude Code の中とは見ない（今までどおり CLAUDECODE で見る）。
    expect(insideCli({ CLAUDE_CODE_SESSION_ID: 's-1' })).toBeUndefined();
  });
});
