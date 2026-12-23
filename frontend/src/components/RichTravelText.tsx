import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  MapPin,
  Sparkles,
  Star,
} from 'lucide-react';
import type { StopItem, TripPlan } from '@/types/protocol';
import { useTripStore } from '@/stores/tripStore';
import { makeFallbackCoverSvg } from '@/utils/format';

export interface LinkedEntity {
  key: string;
  name: string;
  kind: 'attraction' | 'meal' | 'hotel';
  dayIndex: number;
  stop?: StopItem;
  poiId?: string;
  imageUrl?: string;
  rating?: number;
}

/** 从当前行程中提取所有可高亮联动的景点、餐厅与酒店实体表（按名称长度降序，优先匹配长全名） */
export function buildPlanEntityIndex(plan: TripPlan | null): LinkedEntity[] {
  if (!plan) return [];
  const map = new Map<string, LinkedEntity>();

  for (const day of plan.days) {
    for (const stop of day.stops) {
      const clean = stop.name.trim();
      if (clean.length < 2) continue;
      if (!map.has(clean)) {
        map.set(clean, {
          key: `stop_${stop.id}`,
          name: clean,
          kind: stop.kind === 'meal' ? 'meal' : 'attraction',
          dayIndex: day.day_index,
          stop,
          poiId: stop.poi_id || stop.id,
          imageUrl: stop.image_url,
          rating: stop.rating,
        });
      }
      // 同时注册去掉括号分店后缀的主名（>=3字），提高 AI 自然语言提及时的命中率
      const shortName = clean.replace(/(\(.*?\)|（.*?）)$/g, '').trim();
      if (shortName.length >= 3 && !map.has(shortName)) {
        map.set(shortName, {
          key: `stop_short_${stop.id}`,
          name: shortName,
          kind: stop.kind === 'meal' ? 'meal' : 'attraction',
          dayIndex: day.day_index,
          stop,
          poiId: stop.poi_id || stop.id,
          imageUrl: stop.image_url,
          rating: stop.rating,
        });
      }
    }

    if (day.hotel?.name) {
      const hName = day.hotel.name.trim();
      if (hName.length >= 3 && !map.has(hName)) {
        map.set(hName, {
          key: `hotel_${day.day_index}`,
          name: hName,
          kind: 'hotel',
          dayIndex: day.day_index,
          poiId: day.hotel.poi_id,
          imageUrl: day.hotel.image_url,
          rating: day.hotel.rating,
        });
      }
    }
  }

  for (const u of plan.unassigned_stops ?? []) {
    const clean = u.name.trim();
    if (clean.length >= 2 && !map.has(clean)) {
      map.set(clean, {
        key: `unassigned_${u.id}`,
        name: clean,
        kind: u.kind === 'meal' ? 'meal' : 'attraction',
        dayIndex: 0,
        stop: u,
        poiId: u.poi_id || u.id,
        imageUrl: u.image_url,
        rating: u.rating,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => b.name.length - a.name.length);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 渲染单行富文本：支持 **加粗** 与行程实体可点击胶囊高亮 */
function renderInlineRichTokens(
  text: string,
  entities: LinkedEntity[],
  onClickEntity: (entity: LinkedEntity) => void
): React.ReactNode {
  if (!text) return null;

  // 先按 **加粗** 切分，再对普通与加粗片段做地名实体锚点替换
  const boldParts = text.split(/(\*\*[^*]+\*\*)/g);
  const entityPattern =
    entities.length > 0
      ? new RegExp(
          `(${entities.slice(0, 40).map((e) => escapeRegExp(e.name)).join('|')})`,
          'g'
        )
      : null;
  const entityByName = new Map(entities.map((e) => [e.name, e]));

  const renderEntitySplit = (
    segment: string,
    isBoldWrap: boolean,
    keyPrefix: string
  ) => {
    if (!entityPattern) {
      return isBoldWrap ? (
        <strong key={keyPrefix} className="font-bold text-slate-900">
          {segment}
        </strong>
      ) : (
        <React.Fragment key={keyPrefix}>{segment}</React.Fragment>
      );
    }

    const pieces = segment.split(entityPattern);
    return pieces.map((piece, idx) => {
      const matched = entityByName.get(piece);
      if (matched) {
        const badgeCls =
          matched.kind === 'meal'
            ? 'bg-orange-50 text-orange-700 border-orange-200/80 hover:bg-orange-100'
            : matched.kind === 'hotel'
              ? 'bg-indigo-50 text-indigo-700 border-indigo-200/80 hover:bg-indigo-100'
              : 'bg-blue-50 text-blue-700 border-blue-200/80 hover:bg-blue-100';
        return (
          <button
            key={`${keyPrefix}_ent_${idx}`}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClickEntity(matched);
            }}
            className={`inline-flex items-center gap-0.5 mx-0.5 px-1.5 py-0.2 rounded-md border text-[11px] font-semibold align-baseline transition ${badgeCls}`}
            title={
              matched.dayIndex > 0
                ? `点击定位 Day ${matched.dayIndex}「${matched.name}」并查看实拍`
                : `点击查看「${matched.name}」详情`
            }
          >
            <MapPin className="w-2.5 h-2.5 shrink-0" />
            <span>{piece}</span>
            <ArrowUpRight className="w-2.5 h-2.5 opacity-75 shrink-0" />
          </button>
        );
      }
      if (!piece) return null;
      return isBoldWrap ? (
        <strong key={`${keyPrefix}_b_${idx}`} className="font-bold text-slate-900">
          {piece}
        </strong>
      ) : (
        <React.Fragment key={`${keyPrefix}_t_${idx}`}>{piece}</React.Fragment>
      );
    });
  };

  return boldParts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return renderEntitySplit(part.slice(2, -2), true, `bp_${i}`);
    }
    return renderEntitySplit(part, false, `tp_${i}`);
  });
}

interface TipBullet {
  badge: string;
  badgeCls: string;
  body: string;
}

function parseStructuredTips(raw: string): TipBullet[] {
  const cleaned = raw.trim();
  if (!cleaned) return [];

  // 优先按换行切分；若旧数据是一整段话，则按分号或句号智能拆条
  let lines = cleaned
    .split(/\r?\n/)
    .map((l) => l.replace(/^[-*•\d.)、\s]+/, '').trim())
    .filter(Boolean);

  if (lines.length <= 1) {
    const sentences = cleaned
      .split(/[；;。]/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 4);
    if (sentences.length >= 2) {
      lines = sentences;
    }
  }

  return lines.map((line) => {
    const stripped = line.replace(/^[📌🚫🚇🧥🍜🏨💡⚠️]+\s*/, '');
    if (/(预约|门票|抢票|公众号|身份证|购票)/.test(stripped)) {
      return {
        badge: '📌 预约避坑',
        badgeCls: 'bg-rose-50 text-rose-700 border-rose-200/80',
        body: stripped.replace(/^(预约避坑|预约与门票|门票预约)[：:]\s*/, ''),
      };
    }
    if (/(闭馆|周一|错峰|早到|排队|开放)/.test(stripped)) {
      return {
        badge: '🚫 闭馆错峰',
        badgeCls: 'bg-amber-50 text-amber-800 border-amber-200/80',
        body: stripped.replace(/^(闭馆与错峰|闭馆避坑|错峰建议)[：:]\s*/, ''),
      };
    }
    if (/(地铁|打车|公交|机场|高铁|北站|火车站|交通|步行|接驳)/.test(stripped)) {
      return {
        badge: '🚇 交通衔接',
        badgeCls: 'bg-blue-50 text-blue-700 border-blue-200/80',
        body: stripped.replace(/^(落地与市内交通|市内交通|交通建议)[：:]\s*/, ''),
      };
    }
    if (/(穿衣|温差|保暖|防晒|雨伞|天气|外套|舒适鞋)/.test(stripped)) {
      return {
        badge: '🧥 天气穿搭',
        badgeCls: 'bg-sky-50 text-sky-700 border-sky-200/80',
        body: stripped.replace(/^(天气与穿衣|穿衣建议|冬季穿着)[：:]\s*/, ''),
      };
    }
    return {
      badge: '💡 游玩贴士',
      badgeCls: 'bg-indigo-50 text-indigo-700 border-indigo-200/80',
      body: stripped.replace(/^(游玩建议|出行贴士)[：:]\s*/, ''),
    };
  });
}

/**
 * 杂志级结构化「出行贴士」卡片：自动拆分为带分类徽章的干货清单，并支持点击文中景点名联动地图
 */
export const RichTravelTipsCard: React.FC<{
  plan: TripPlan;
  defaultCollapsedOnMobile?: boolean;
}> = ({ plan, defaultCollapsedOnMobile = false }) => {
  const setActiveDayIndex = useTripStore((s) => s.setActiveDayIndex);
  const setSelectedStopId = useTripStore((s) => s.setSelectedStopId);
  const setInspectingPoi = useTripStore((s) => s.setInspectingPoi);

  const [collapsed, setCollapsed] = useState(defaultCollapsedOnMobile);

  const entities = useMemo(() => buildPlanEntityIndex(plan), [plan]);
  const bullets = useMemo(
    () => parseStructuredTips(plan.overall_suggestions || ''),
    [plan.overall_suggestions]
  );

  if (bullets.length === 0) return null;

  const handleEntityClick = (ent: LinkedEntity) => {
    if (ent.dayIndex > 0) {
      setActiveDayIndex(ent.dayIndex);
    }
    if (ent.stop) {
      setSelectedStopId(ent.stop.id);
    } else if (ent.poiId) {
      setInspectingPoi({ poiId: ent.poiId });
    }
  };

  return (
    <div className="bg-white border border-blue-200/80 rounded-2xl p-3.5 shadow-sm">
      <button
        type="button"
        onClick={() => setCollapsed((v) => !v)}
        className="w-full flex items-center justify-between gap-2 text-left"
      >
        <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-blue-600 shrink-0" />
          出行必看攻略贴士（{bullets.length} 条）
        </span>
        <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-blue-600">
          {collapsed ? '展开' : '收起'}
          {collapsed ? (
            <ChevronDown className="w-3.5 h-3.5" />
          ) : (
            <ChevronUp className="w-3.5 h-3.5" />
          )}
        </span>
      </button>

      {!collapsed && (
        <ul className="mt-2.5 space-y-2 text-xs text-slate-700 leading-relaxed">
          {bullets.map((b, idx) => (
            <li
              key={idx}
              className="rounded-xl bg-slate-50/90 border border-slate-200/60 px-2.5 py-2 flex items-start gap-2"
            >
              <span
                className={`px-1.5 py-0.5 rounded-md border text-[10px] font-bold shrink-0 mt-0.5 ${b.badgeCls}`}
              >
                {b.badge}
              </span>
              <div className="min-w-0 flex-1">
                {renderInlineRichTokens(b.body, entities, handleEntityClick)}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

function parseMarkdownTableRows(lines: string[]): string[][] | null {
  if (lines.length < 2) return null;
  const rows = lines
    .filter((l) => !/^\s*\|?[\s:-]+\|[\s|:-]*$/.test(l))
    .map((l) =>
      l
        .trim()
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((c) => c.trim())
    )
    .filter((r) => r.length >= 2);
  return rows.length >= 2 ? rows : null;
}

/**
 * AI 对话富文本图文消息渲染器：
 * 支持分点列表、加粗小标题、Markdown 对比表格、行内可点击景点胶囊，以及自动挂载提及景点的高德实拍横滑图卡
 */
export const RichChatContent: React.FC<{
  content: string;
  plan: TripPlan;
  onAfterSelectEntity?: () => void;
}> = ({ content, plan, onAfterSelectEntity }) => {
  const setActiveDayIndex = useTripStore((s) => s.setActiveDayIndex);
  const setSelectedStopId = useTripStore((s) => s.setSelectedStopId);
  const setInspectingPoi = useTripStore((s) => s.setInspectingPoi);

  const entities = useMemo(() => buildPlanEntityIndex(plan), [plan]);

  // 收集本条 AI 回复中提及的行程站点，在气泡底部自动生成携程式实拍图文横滑卡
  const mentionedCards = useMemo(() => {
    const seenPoi = new Set<string>();
    const list: LinkedEntity[] = [];
    for (const ent of entities) {
      const uniqKey = ent.poiId || ent.name;
      if (seenPoi.has(uniqKey)) continue;
      if (content.includes(ent.name)) {
        seenPoi.add(uniqKey);
        list.push(ent);
        if (list.length >= 6) break;
      }
    }
    return list;
  }, [content, entities]);

  const handleEntityClick = (ent: LinkedEntity) => {
    if (ent.dayIndex > 0) {
      setActiveDayIndex(ent.dayIndex);
    }
    if (ent.stop) {
      setSelectedStopId(ent.stop.id);
      setInspectingPoi({
        poiId: ent.stop.poi_id || ent.stop.id,
        fallbackStop: ent.stop,
      });
    } else if (ent.poiId) {
      setInspectingPoi({ poiId: ent.poiId });
    }
    onAfterSelectEntity?.();
  };

  // 将 Markdown 文本分块解析为段落、标题、列表与表格
  const blocks = useMemo(() => {
    const rawLines = content.split(/\r?\n/);
    const out: Array<
      | { type: 'heading'; text: string }
      | { type: 'list'; items: string[] }
      | { type: 'table'; rows: string[][] }
      | { type: 'paragraph'; text: string }
    > = [];

    let i = 0;
    while (i < rawLines.length) {
      const line = rawLines[i].trim();
      if (!line) {
        i += 1;
        continue;
      }

      // Markdown 表格块
      if (line.includes('|') && i + 1 < rawLines.length && rawLines[i + 1].includes('|')) {
        const tblLines: string[] = [];
        while (i < rawLines.length && rawLines[i].includes('|')) {
          tblLines.push(rawLines[i]);
          i += 1;
        }
        const rows = parseMarkdownTableRows(tblLines);
        if (rows) {
          out.push({ type: 'table', rows });
          continue;
        }
      }

      // Markdown 标题
      const hMatch = /^#{1,4}\s+(.+)$/.exec(line);
      if (hMatch) {
        out.push({ type: 'heading', text: hMatch[1].trim() });
        i += 1;
        continue;
      }

      // 无序或有序列表块
      if (/^(?:[-*•]|\d+[.)、])\s+/.test(line)) {
        const items: string[] = [];
        while (
          i < rawLines.length &&
          /^(?:[-*•]|\d+[.)、])\s+/.test(rawLines[i].trim())
        ) {
          items.push(
            rawLines[i]
              .trim()
              .replace(/^(?:[-*•]|\d+[.)、])\s+/, '')
              .trim()
          );
          i += 1;
        }
        out.push({ type: 'list', items });
        continue;
      }

      out.push({ type: 'paragraph', text: line });
      i += 1;
    }

    return out;
  }, [content]);

  return (
    <div className="space-y-2 text-xs leading-relaxed text-slate-800">
      {blocks.map((blk, bIdx) => {
        if (blk.type === 'heading') {
          return (
            <div
              key={bIdx}
              className="font-extrabold text-slate-900 text-[13px] pt-1"
            >
              {renderInlineRichTokens(blk.text, entities, handleEntityClick)}
            </div>
          );
        }

        if (blk.type === 'list') {
          return (
            <ul key={bIdx} className="space-y-1.5 pl-1">
              {blk.items.map((it, idx) => (
                <li key={idx} className="flex items-start gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0 mt-1.5" />
                  <div className="min-w-0 flex-1">
                    {renderInlineRichTokens(it, entities, handleEntityClick)}
                  </div>
                </li>
              ))}
            </ul>
          );
        }

        if (blk.type === 'table') {
          const [header, ...bodyRows] = blk.rows;
          return (
            <div
              key={bIdx}
              className="overflow-x-auto rounded-xl border border-slate-200 bg-white my-1"
            >
              <table className="w-full text-[11px] text-left border-collapse">
                <thead className="bg-slate-100/90 text-slate-700 font-bold">
                  <tr>
                    {header.map((cell, cIdx) => (
                      <th
                        key={cIdx}
                        className="px-2.5 py-1.5 border-b border-slate-200 whitespace-nowrap"
                      >
                        {cell}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {bodyRows.map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-slate-50/70">
                      {row.map((cell, cIdx) => (
                        <td key={cIdx} className="px-2.5 py-1.5 text-slate-700">
                          {renderInlineRichTokens(
                            cell,
                            entities,
                            handleEntityClick
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        return (
          <p key={bIdx} className="break-words">
            {renderInlineRichTokens(blk.text, entities, handleEntityClick)}
          </p>
        );
      })}

      {/* 提及景点的高德实拍图文横滑卡带（对标视频 01:07~01:17 图文混排视觉） */}
      {mentionedCards.length > 0 && (
        <div className="pt-1.5 flex items-stretch gap-2 overflow-x-auto no-scrollbar">
          {mentionedCards.map((card, idx) => {
            const cover = card.imageUrl || makeFallbackCoverSvg(card.name, idx);
            return (
              <button
                key={card.key}
                type="button"
                onClick={() => handleEntityClick(card)}
                className="group relative w-36 h-24 rounded-xl overflow-hidden shrink-0 border border-slate-200/80 shadow-sm text-left bg-slate-200"
              >
                <img
                  src={cover}
                  alt={card.name}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.src = makeFallbackCoverSvg(card.name, idx);
                  }}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-900/20 to-transparent" />
                {card.dayIndex > 0 && (
                  <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/55 backdrop-blur-sm text-[10px] font-bold text-white">
                    Day {card.dayIndex}
                  </span>
                )}
                <div className="absolute bottom-1.5 left-2 right-2 flex items-end justify-between gap-1 text-white">
                  <span className="text-[11px] font-bold leading-tight line-clamp-1">
                    {card.name}
                  </span>
                  {card.rating !== undefined && card.rating > 0 && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-300 shrink-0">
                      <Star className="w-2.5 h-2.5 fill-amber-300 text-amber-300" />
                      {card.rating}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
