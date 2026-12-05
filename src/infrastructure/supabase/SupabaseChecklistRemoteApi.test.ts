import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { FakeSupabaseClient } from '../../testing/FakeSupabaseClient';
import { RemoteCallError } from './errors';
import { SupabaseChecklistRemoteApi } from './SupabaseChecklistRemoteApi';

// 通信部分そのものは結合テスト（9.14）で確かめる。ここでは RPC の引数と Realtime の対応表（9.5）だけ
function setup() {
  const client = new FakeSupabaseClient();
  const api = new SupabaseChecklistRemoteApi(client as unknown as SupabaseClient);
  return { client, api };
}

describe('SupabaseChecklistRemoteApi', () => {
  it('saveChecklist は save_checklist を p_ 付きの引数で呼ぶ。業務エラーは RemoteCallError', async () => {
    const { client, api } = setup();
    const checklist = {
      id: 'c1',
      household_id: 'h1',
      name: '保育園',
      last_reset_at: null,
      last_reset_by: null,
      sort_order: 1000,
      created_at: '2026-11-28T00:00:00.000Z',
      updated_at: '2026-11-28T00:00:00.000Z',
    };
    await api.saveChecklist({ mode: 'items_only', checklist, upsertItems: [], deleteItemIds: ['i1'] });
    expect(client.calls[0]).toEqual({
      fn: 'save_checklist',
      args: { p_mode: 'items_only', p_checklist: checklist, p_upsert_items: [], p_delete_item_ids: ['i1'] },
    });
    client.respond('save_checklist', {
      data: null,
      error: { message: 'checklist_not_found', code: 'P0001', details: '', hint: '' },
      status: 400,
    });
    const e = await api
      .saveChecklist({ mode: 'update', checklist, upsertItems: [], deleteItemIds: [] })
      .catch((x: unknown) => x);
    expect(e).toBeInstanceOf(RemoteCallError);
    expect(e).toMatchObject({ kind: 'server', code: 'P0001', message: 'checklist_not_found' });
  });

  it('subscribe: household:<id> に対応表どおり登録し、行の ID だけを伝える', () => {
    const { client, api } = setup();
    const seen: string[] = [];
    const off = api.subscribe('h1', {
      onChecklistChanged: (id) => seen.push(`changed:${id}`),
      onChecklistDeleted: (id) => seen.push(`deleted:${id}`),
      onItemChanged: (id) => seen.push(`item:${id}`),
      onStatus: (s) => seen.push(`status:${s}`),
    });
    const channel = client.channels[0]!;
    expect(channel.topic).toMatch(/^household:h1:\d+$/);
    expect(channel.bindings.map((b) => b.filter)).toEqual([
      { event: 'INSERT', schema: 'public', table: 'checklists', filter: 'household_id=eq.h1' },
      { event: 'UPDATE', schema: 'public', table: 'checklists', filter: 'household_id=eq.h1' },
      { event: 'DELETE', schema: 'public', table: 'checklists' },
      { event: 'INSERT', schema: 'public', table: 'items', filter: 'household_id=eq.h1' },
      { event: 'UPDATE', schema: 'public', table: 'items', filter: 'household_id=eq.h1' },
    ]);
    const [insertList, , deleteList, insertItem] = channel.bindings;
    insertList?.callback({ eventType: 'INSERT', new: { id: 'c1' }, old: {} });
    deleteList?.callback({ eventType: 'DELETE', new: {}, old: { id: 'c2' } });
    insertItem?.callback({ eventType: 'INSERT', new: { id: 'i1', checklist_id: 'c3' }, old: {} });
    channel.statusCallback?.('SUBSCRIBED');
    channel.statusCallback?.('TIMED_OUT');
    channel.statusCallback?.('CLOSED');
    expect(seen).toEqual([
      'changed:c1',
      'deleted:c2',
      'item:c3',
      'status:subscribed',
      'status:disconnected',
      'status:disconnected',
    ]);
    off();
    expect(client.removed).toEqual([channel]);
    channel.statusCallback?.('CLOSED');
    expect(seen).toHaveLength(6);
  });
});
