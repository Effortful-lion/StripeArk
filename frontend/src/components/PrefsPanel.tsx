import React, { useEffect, useState } from 'react';
import { Check, Plus, Sparkles, Trash2, X } from 'lucide-react';
import type { CustomPrefItem, TransportMode } from '@/types/protocol';
import { useAuthStore } from '@/stores/authStore';
import {
  aggregatePrefsHistory,
  clearPrefsMemory,
  loadAutoPrefsLog,
  loadPrefsHistory,
  loadPrefsMemory,
  savePrefsSnapshot,
  type AutoPrefsLogEntry,
} from '@/utils/prefsMemory';
import {
  ACCOMMODATION_OPTIONS,
  PREFERENCE_TAGS,
  TRANSPORT_OPTIONS,
} from '@/utils/travelOptions';

interface PrefsPanelProps {
  open: boolean;
  onClose: () => void;
}

/** 「我的偏好」：查看/编辑系统记住的旅行偏好（登录→云端档案；未登录→本地记忆） */
export const PrefsPanel: React.FC<PrefsPanelProps> = ({ open, onClose }) => {
  const user = useAuthStore((s) => s.user);
  const profile = useAuthStore((s) => s.profile);
  const updateProfile = useAuthStore((s) => s.updateProfile);

  const [preferences, setPreferences] = useState<string[]>([]);
  const [accommodation, setAccommodation] = useState(ACCOMMODATION_OPTIONS[1]);
  const [transportation, setTransportation] = useState<TransportMode>('driving');
  const [cities, setCities] = useState<string[]>([]);
  const [cityDraft, setCityDraft] = useState('');
  const [companionNote, setCompanionNote] = useState('');
  const [customPrefs, setCustomPrefs] = useState<CustomPrefItem[]>([]);
  const [historyTop, setHistoryTop] = useState<string[]>([]);
  const [autoLog, setAutoLog] = useState<AutoPrefsLogEntry[]>([]);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!open) return;
    setNotice('');
    if (user && profile) {
      setPreferences(profile.preferences ?? []);
      setAccommodation(profile.accommodation || ACCOMMODATION_OPTIONS[1]);
      setTransportation(profile.transportation || 'driving');
      setCities(profile.favorite_cities ?? []);
      setCompanionNote(profile.companion_note ?? '');
      setCustomPrefs(profile.custom_prefs ?? []);
    } else {
      const mem = loadPrefsMemory();
      setPreferences(mem?.preferences ?? []);
      setAccommodation(mem?.accommodation || ACCOMMODATION_OPTIONS[1]);
      setTransportation(mem?.transportation || 'driving');
      setCities(mem?.city ? [mem.city] : []);
      setCompanionNote('');
      setCustomPrefs(mem?.customPrefs ?? []);
    }
    setHistoryTop(aggregatePrefsHistory(loadPrefsHistory()).preferences);
    setAutoLog(loadAutoPrefsLog());
    setCityDraft('');
  }, [open, user, profile]);

  if (!open) return null;

  const togglePref = (tag: string) => {
    setPreferences((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const addCity = () => {
    const s = cityDraft.trim();
    if (!s) return;
    setCities((prev) => (prev.includes(s) ? prev : [...prev, s].slice(0, 5)));
    setCityDraft('');
  };

  const updateCustom = (idx: number, field: 'label' | 'value', val: string) => {
    setCustomPrefs((prev) => prev.map((item, i) => (i === idx ? { ...item, [field]: val } : item)));
  };

  const addCustom = (label = '') => {
    setCustomPrefs((prev) => [...prev, { label, value: '' }].slice(0, 30));
  };

  const removeCustom = (idx: number) => {
    setCustomPrefs((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSave = async () => {
    setSaving(true);
    setNotice('');
    try {
      const cleanedCustom = customPrefs
        .map((c) => ({ label: c.label.trim(), value: c.value.trim() }))
        .filter((c) => c.label && c.value)
        .slice(0, 30);
      setCustomPrefs(cleanedCustom);
      const snapshot = {
        preferences,
        accommodation,
        transportation,
        city: cities[0],
        customPrefs: cleanedCustom,
      };
      if (user) {
        await updateProfile({
          preferences,
          accommodation,
          transportation,
          favorite_cities: cities,
          companion_note: companionNote,
          custom_prefs: cleanedCustom,
        });
        savePrefsSnapshot(snapshot);
        setNotice('已保存到云端档案，下次生成行程会自动预填 ✓');
      } else {
        savePrefsSnapshot(snapshot);
        setNotice('已保存到本地记忆，下次生成行程会自动预填 ✓');
      }
    } catch (err) {
      setNotice(`保存失败：${err instanceof Error ? err.message : '请稍后重试'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleClear = () => {
    clearPrefsMemory();
    setPreferences([]);
    setAccommodation(ACCOMMODATION_OPTIONS[1]);
    setTransportation('driving');
    setCities([]);
    setCompanionNote('');
    setCustomPrefs([]);
    setHistoryTop([]);
    setAutoLog([]);
    if (user) {
      void updateProfile({
        preferences: [],
        accommodation: ACCOMMODATION_OPTIONS[1],
        transportation: 'driving',
        favorite_cities: [],
        companion_note: '',
        custom_prefs: [],
      }).catch(() => {});
    }
    setNotice('已清空偏好记忆');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 no-print"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full max-h-[88dvh] sm:max-h-[90vh] overflow-y-auto pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white z-10">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-600" />
              我的偏好
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {user
                ? `登录中（${user.email}）· 偏好保存在云端档案，换设备也能用`
                : '未登录 · 偏好只记在这台设备的浏览器里（登录后可云端同步）'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
            title="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 text-xs">
          {/* 旅行偏好标签 */}
          <div>
            <div className="font-semibold text-slate-700 mb-2">旅行偏好标签（可多选）</div>
            <div className="flex flex-wrap gap-2">
              {PREFERENCE_TAGS.map((tag) => {
                const active = preferences.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => togglePref(tag)}
                    className={`px-3 py-1 rounded-full border text-xs font-medium transition ${
                      active
                        ? 'bg-blue-50 border-blue-500 text-blue-700'
                        : 'bg-white border-slate-200 text-slate-600 hover:border-blue-300'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
            {historyTop.length > 0 && (
              <div className="mt-2 text-[11px] text-slate-400">
                历史常用：{historyTop.join('、')}
              </div>
            )}
          </div>

          {/* 住宿档次 */}
          <div>
            <div className="font-semibold text-slate-700 mb-2">住宿档次偏好</div>
            <select
              value={accommodation}
              onChange={(e) => setAccommodation(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {ACCOMMODATION_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>

          {/* 默认交通方式 */}
          <div>
            <div className="font-semibold text-slate-700 mb-2">默认市内交通方式</div>
            <select
              value={transportation}
              onChange={(e) => setTransportation(e.target.value as TransportMode)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {TRANSPORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>

          {/* 常用城市 */}
          <div>
            <div className="font-semibold text-slate-700 mb-2">常用城市（最多 5 个）</div>
            <div className="flex flex-wrap gap-1.5 mb-1.5">
              {cities.map((c) => (
                <span
                  key={c}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-xs"
                >
                  {c}
                  <button
                    type="button"
                    onClick={() => setCities((prev) => prev.filter((x) => x !== c))}
                    className="text-blue-400 hover:text-blue-700"
                    title="移除"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={cityDraft}
                onChange={(e) => setCityDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addCity();
                  }
                }}
                placeholder="输入城市名，回车添加"
                className="flex-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="button"
                onClick={addCity}
                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold"
              >
                添加
              </button>
            </div>
          </div>

          {/* 出行人备注（仅登录时存云端） */}
          {user && (
            <div>
              <div className="font-semibold text-slate-700 mb-2">出行人备注（选填）</div>
              <input
                type="text"
                value={companionNote}
                onChange={(e) => setCompanionNote(e.target.value)}
                placeholder="如：带老人小孩、不吃辣"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          )}

          {/* 最近从对话自动收集沉淀的偏好 */}
          {/* 更多自定义偏好：任意类别自由填写（吃辣否、晕车否……） */}
          <div>
            <div className="font-semibold text-slate-700 mb-1.5">
              更多自定义偏好（吃辣否、晕车否……任意类别都能记）
            </div>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {['吃辣', '晕车', '忌口', '同行人'].map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => addCustom(q)}
                  className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full border border-dashed border-slate-300 text-[11px] text-slate-500 hover:border-blue-400 hover:text-blue-600"
                  title={`添加一条「${q}」`}
                >
                  <Plus className="w-2.5 h-2.5" />
                  {q}
                </button>
              ))}
            </div>
            <div className="space-y-1.5">
              {customPrefs.map((item, idx) => (
                <div key={`custom-${idx}`} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={item.label}
                    onChange={(e) => updateCustom(idx, 'label', e.target.value)}
                    placeholder="类别，如 吃辣"
                    aria-label={`自定义偏好${idx + 1}类别`}
                    className="w-28 rounded-lg border border-slate-300 px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <input
                    type="text"
                    value={item.value}
                    onChange={(e) => updateCustom(idx, 'value', e.target.value)}
                    placeholder="内容，如 不吃辣"
                    aria-label={`自定义偏好${idx + 1}内容`}
                    className="flex-1 rounded-lg border border-slate-300 px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => removeCustom(idx)}
                    className="p-1 rounded-lg text-slate-300 hover:text-red-500 hover:bg-red-50"
                    title="删除这一条"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => addCustom()}
              className="mt-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
            >
              <Plus className="w-3 h-3" />
              添加一条自定义偏好
            </button>
          </div>

          {/* 最近从对话自动收集沉淀的偏好 */}
          {autoLog.length > 0 && (
            <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-3">
              <div className="font-semibold text-slate-700 mb-1.5">最近从对话自动记住</div>
              <ul className="space-y-1">
                {autoLog.slice(0, 5).map((e) => (
                  <li key={e.ts} className="text-[11px] text-slate-600 leading-relaxed">
                    · {e.summary}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {notice && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
              {notice}
            </div>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 text-slate-500 hover:text-red-600 hover:border-red-200 text-xs font-semibold"
            >
              <Trash2 className="w-3.5 h-3.5" />
              清空偏好
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              {saving ? '保存中...' : '保存偏好'}
            </button>
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            保存后，每次点「新建规划」都会按这里的偏好自动预填；生成行程时的新选择也会自动更新记忆。
          </p>
        </div>
      </div>
    </div>
  );
};
