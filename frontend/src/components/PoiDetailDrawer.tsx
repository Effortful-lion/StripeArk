import React, { useEffect, useState } from 'react';
import { Clock, ExternalLink, Loader2, MapPin, Phone, Star, X } from 'lucide-react';
import type { POIDetail } from '@/types/protocol';
import { getPoiDetail } from '@/services/api';
import { useTripStore } from '@/stores/tripStore';
import { makeFallbackCoverSvg } from '@/utils/format';
import { buildAmapMarkerUri, isValidGcj02 } from '@/utils/geo';

export const PoiDetailDrawer: React.FC = () => {
  const inspecting = useTripStore((s) => s.inspectingPoi);
  const setInspectingPoi = useTripStore((s) => s.setInspectingPoi);

  const [detail, setDetail] = useState<POIDetail | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!inspecting) {
      setDetail(null);
      return;
    }

    const ctrl = new AbortController();
    setLoading(true);

    getPoiDetail(inspecting.poiId, ctrl.signal)
      .then((res) => {
        setDetail(res);
        setLoading(false);
      })
      .catch(() => {
        // 降级回退使用当前卡片已有的站点元数据，绝不报错空白
        const fb = inspecting.fallbackStop;
        if (fb) {
          setDetail({
            poi_id: fb.poi_id || fb.id,
            name: fb.name,
            category: fb.kind === 'meal' ? '精选餐饮' : '精选景点',
            address: fb.address,
            location: fb.location,
            rating: fb.rating,
            cost: fb.cost,
            image_url: fb.image_url,
            photos: fb.image_url ? [fb.image_url] : [],
          });
        }
        setLoading(false);
      });

    return () => ctrl.abort();
  }, [inspecting]);

  if (!inspecting) return null;

  const displayName = detail?.name || inspecting.fallbackStop?.name || '地点详情';
  const displayLoc = detail?.location || inspecting.fallbackStop?.location;
  const photos =
    detail?.photos && detail.photos.length > 0
      ? detail.photos
      : detail?.image_url
        ? [detail.image_url]
        : [makeFallbackCoverSvg(displayName)];

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-end sm:items-stretch justify-end no-print"
      onClick={() => setInspectingPoi(null)}
    >
      <div
        className="bg-white w-full sm:max-w-md h-[86dvh] sm:h-full rounded-t-2xl sm:rounded-none shadow-2xl border-t sm:border-t-0 sm:border-l border-slate-200 flex flex-col overflow-hidden pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 truncate">
            {displayName}
          </h3>
          <button
            type="button"
            onClick={() => setInspectingPoi(null)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
              正在加载高德 POI 详情...
            </div>
          ) : (
            <>
              {/* 高德实拍图展示（带防盗链与 SVG 兜底） */}
              <div className="grid grid-cols-1 gap-2">
                {photos.slice(0, 3).map((src, i) => (
                  <img
                    key={`${src}_${i}`}
                    src={src}
                    alt={displayName}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.src = makeFallbackCoverSvg(displayName, i);
                    }}
                    className="w-full h-44 object-cover rounded-xl bg-slate-100 border border-slate-200/70"
                  />
                ))}
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  {detail?.category && (
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-blue-700">
                      {detail.category}
                    </span>
                  )}
                  {detail?.business_area && (
                    <span className="px-2.5 py-0.5 rounded-full text-xs bg-slate-100 text-slate-600">
                      {detail.business_area}
                    </span>
                  )}
                  {detail?.rating !== undefined && (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-600">
                      <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                      {detail.rating} 分
                    </span>
                  )}
                  {detail?.cost !== undefined && (
                    <span className="text-xs font-semibold text-emerald-700">
                      参考花费 ¥{detail.cost}
                    </span>
                  )}
                </div>

                <div className="text-xs text-slate-600 space-y-1.5 pt-2">
                  <div className="flex items-start gap-2">
                    <MapPin className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
                    <span>{detail?.address || inspecting.fallbackStop?.address}</span>
                  </div>
                  {detail?.open_time && (
                    <div className="flex items-start gap-2">
                      <Clock className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
                      <span>营业/开放时间：{detail.open_time}</span>
                    </div>
                  )}
                  {detail?.tel && (
                    <div className="flex items-start gap-2">
                      <Phone className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
                      <span>联系电话：{detail.tel}</span>
                    </div>
                  )}
                </div>

                {inspecting.fallbackStop?.description && (
                  <div className="mt-3 p-3 rounded-xl bg-slate-50 border border-slate-200/70 text-xs text-slate-700 leading-relaxed">
                    <div className="font-semibold text-slate-900 mb-1">行程推荐备注</div>
                    {inspecting.fallbackStop.description}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {displayLoc && isValidGcj02(displayLoc) && (
          <div className="p-4 border-t border-slate-100">
            <a
              href={buildAmapMarkerUri(displayLoc, displayName)}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm transition"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              在高德地图中打开导航
            </a>
          </div>
        )}
      </div>
    </div>
  );
};
