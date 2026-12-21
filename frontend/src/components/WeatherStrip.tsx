import React from 'react';
import { CloudSun, RefreshCw } from 'lucide-react';
import { useTripStore } from '@/stores/tripStore';

export const WeatherStrip: React.FC = () => {
  const tripPlan = useTripStore((s) => s.tripPlan);
  const isRefreshing = useTripStore((s) => s.isRefreshingWeather);
  const refreshWeather = useTripStore((s) => s.refreshWeather);

  if (!tripPlan || tripPlan.weather_info.length === 0) return null;

  return (
    <section className="bg-white border border-slate-200/90 rounded-2xl p-3.5 shadow-sm">
      <div className="flex items-center justify-between mb-2.5">
        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
          <CloudSun className="w-4 h-4 text-sky-500" />
          <span>{tripPlan.city} 天气预报</span>
        </div>
        <button
          type="button"
          disabled={isRefreshing}
          onClick={() => void refreshWeather()}
          className="no-print inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-blue-600 disabled:opacity-50 transition"
          title="调用 GET /api/map/weather 独立刷新最新天气"
        >
          <RefreshCw className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`} />
          刷新
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {tripPlan.weather_info.slice(0, 4).map((w) => (
          <div
            key={w.date}
            className="bg-sky-50/60 border border-sky-100 rounded-xl px-2.5 py-2 text-xs"
          >
            <div className="text-[11px] text-slate-500 font-medium">
              {w.date.slice(5)}
            </div>
            <div className="font-semibold text-slate-800 mt-0.5 truncate">
              {w.day_weather}
            </div>
            <div className="text-[11px] text-sky-700 font-bold mt-0.5">
              {w.night_temp}° ~ {w.day_temp}°C
            </div>
            <div className="text-[10px] text-slate-400 truncate">
              {w.wind_direction} {w.wind_power}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};
