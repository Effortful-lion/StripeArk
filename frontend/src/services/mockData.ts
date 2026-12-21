import type {
  DayPlan,
  HealthData,
  Location,
  POIDetail,
  POIItem,
  POISearchQuery,
  RouteCalcData,
  RouteCalcRequest,
  RouteSegment,
  StopItem,
  TransportMode,
  TripChatData,
  TripChatRequest,
  TripPlan,
  TripPlanRequest,
  WeatherInfo,
} from '@/types/protocol';

interface CityPreset {
  center: Location;
  hotel: { name: string; address: string; location: Location; price: number; type: string };
  pois: POIDetail[];
}

const CITY_PRESETS: Record<string, CityPreset> = {
  泉州: {
    center: { lng: 118.589421, lat: 24.908853 },
    hotel: {
      name: '泉州西街钟楼漫心府酒店',
      address: '鲤城区西街186号近钟楼路口',
      location: { lng: 118.586812, lat: 24.910215 },
      price: 380,
      type: '古城精品酒店',
    },
    pois: [
      {
        poi_id: 'B025003K9A',
        name: '泉州开元寺',
        category: '历史古建',
        address: '鲤城区西街176号',
        location: { lng: 118.583551, lat: 24.913672 },
        rating: 4.9,
        cost: 0,
        tel: '0595-22383285',
        open_time: '06:30-17:30',
        business_area: '西街商圈',
        image_url: 'https://images.unsplash.com/photo-1547981609-4b6bfe67ca0b?auto=format&fit=crop&w=800&q=80',
        photos: ['https://images.unsplash.com/photo-1547981609-4b6bfe67ca0b?auto=format&fit=crop&w=800&q=80'],
      },
      {
        poi_id: 'B025008M1B',
        name: '水门国仔面线糊(西街店)',
        category: '地道美食',
        address: '鲤城区西街112号',
        location: { lng: 118.58612, lat: 24.91145 },
        rating: 4.7,
        cost: 28,
        tel: '0595-22281910',
        open_time: '06:30-21:00',
        business_area: '西街商圈',
        image_url: 'https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=800&q=80',
        photos: ['https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=800&q=80'],
      },
      {
        poi_id: 'B025001C2D',
        name: '泉州钟楼与中山中路骑楼',
        category: '历史街区',
        address: '鲤城区东街与西街交叉口',
        location: { lng: 118.58921, lat: 24.91018 },
        rating: 4.8,
        cost: 0,
        open_time: '全天开放',
        business_area: '中山路商圈',
        image_url: 'https://images.unsplash.com/photo-1508804185872-d7badad00f7d?auto=format&fit=crop&w=800&q=80',
        photos: ['https://images.unsplash.com/photo-1508804185872-d7badad00f7d?auto=format&fit=crop&w=800&q=80'],
      },
      {
        poi_id: 'B025005J4E',
        name: '斯丹姜母鸭(涂门街总店)',
        category: '地道美食',
        address: '鲤城区涂门街104号',
        location: { lng: 118.59195, lat: 24.90462 },
        rating: 4.6,
        cost: 65,
        tel: '0595-22195028',
        open_time: '10:00-22:00',
        business_area: '涂门街商圈',
        image_url: 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=800&q=80',
        photos: ['https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=800&q=80'],
      },
      {
        poi_id: 'B025002Q8F',
        name: '清净寺与关岳庙',
        category: '历史古建',
        address: '鲤城区涂门街108-186号',
        location: { lng: 118.59364, lat: 24.90418 },
        rating: 4.8,
        cost: 3,
        open_time: '08:00-17:30',
        business_area: '涂门街商圈',
        image_url: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&w=800&q=80',
        photos: ['https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&w=800&q=80'],
      },
      {
        poi_id: 'B025009X7G',
        name: '秉正堂石花膏(天后宫总店)',
        category: '甜品小吃',
        address: '鲤城区天后路1-3号',
        location: { lng: 118.58956, lat: 24.89621 },
        rating: 4.7,
        cost: 22,
        open_time: '09:00-22:30',
        business_area: '天后宫商圈',
        image_url: 'https://images.unsplash.com/photo-1551024709-8f23befc6f87?auto=format&fit=crop&w=800&q=80',
        photos: ['https://images.unsplash.com/photo-1551024709-8f23befc6f87?auto=format&fit=crop&w=800&q=80'],
      },
      {
        poi_id: 'B025011Z3H',
        name: '蟳埔民俗文化村(簪花围体验)',
        category: '民俗非遗',
        address: '丰泽区东海街道蟳埔社区',
        location: { lng: 118.65982, lat: 24.86915 },
        rating: 4.7,
        cost: 40,
        open_time: '全天开放',
        business_area: '东海商圈',
        image_url: 'https://images.unsplash.com/photo-1528164344705-475426879c0d?auto=format&fit=crop&w=800&q=80',
        photos: ['https://images.unsplash.com/photo-1528164344705-475426879c0d?auto=format&fit=crop&w=800&q=80'],
      },
      {
        poi_id: 'B025012W5J',
        name: '泉州海外交通史博物馆',
        category: '室内博物馆',
        address: '丰泽区东湖街425号',
        location: { lng: 118.61045, lat: 24.91268 },
        rating: 4.9,
        cost: 0,
        open_time: '09:00-17:00 (周一闭馆)',
        business_area: '东湖商圈',
        image_url: 'https://images.unsplash.com/photo-1566127444979-b3d2b654e3d7?auto=format&fit=crop&w=800&q=80',
        photos: ['https://images.unsplash.com/photo-1566127444979-b3d2b654e3d7?auto=format&fit=crop&w=800&q=80'],
      },
      {
        poi_id: 'B025015L9K',
        name: '洛阳桥(万安桥古迹)',
        category: '海丝古迹',
        address: '洛江区万安街道桥南街',
        location: { lng: 118.67742, lat: 24.95628 },
        rating: 4.8,
        cost: 0,
        open_time: '全天开放',
        business_area: '洛阳江畔',
        image_url: 'https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e?auto=format&fit=crop&w=800&q=80',
        photos: ['https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e?auto=format&fit=crop&w=800&q=80'],
      },
    ],
  },
  杭州: {
    center: { lng: 120.15507, lat: 30.274085 },
    hotel: {
      name: '杭州西湖湖滨银泰亚朵S酒店',
      address: '上城区延安路245号近龙翔桥地铁站',
      location: { lng: 120.16318, lat: 30.25642 },
      price: 460,
      type: '舒适型酒店',
    },
    pois: [
      {
        poi_id: 'B023B001HZ',
        name: '西湖断桥残雪与白堤',
        category: '自然风光',
        address: '西湖区北山街断桥路口',
        location: { lng: 120.15124, lat: 30.25912 },
        rating: 4.9,
        cost: 0,
        open_time: '全天开放',
        business_area: '西湖景区',
        image_url: 'https://images.unsplash.com/photo-1599571234909-29ed5d1321d6?auto=format&fit=crop&w=800&q=80',
        photos: ['https://images.unsplash.com/photo-1599571234909-29ed5d1321d6?auto=format&fit=crop&w=800&q=80'],
      },
      {
        poi_id: 'B023B002HZ',
        name: '楼外楼(孤山路总店)',
        category: '杭帮名菜',
        address: '西湖区孤山路30号',
        location: { lng: 120.14021, lat: 30.25165 },
        rating: 4.6,
        cost: 138,
        open_time: '10:30-20:30',
        business_area: '孤山景区',
        image_url: 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=800&q=80',
        photos: ['https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=800&q=80'],
      },
      {
        poi_id: 'B023B003HZ',
        name: '浙江省博物馆(孤山馆区)',
        category: '室内博物馆',
        address: '西湖区孤山路25号',
        location: { lng: 120.14215, lat: 30.25205 },
        rating: 4.8,
        cost: 0,
        open_time: '09:00-17:00',
        business_area: '孤山景区',
        image_url: 'https://images.unsplash.com/photo-1566127444979-b3d2b654e3d7?auto=format&fit=crop&w=800&q=80',
        photos: ['https://images.unsplash.com/photo-1566127444979-b3d2b654e3d7?auto=format&fit=crop&w=800&q=80'],
      },
      {
        poi_id: 'B023B004HZ',
        name: '灵隐寺与飞来峰景区',
        category: '历史古建',
        address: '西湖区灵隐路法云弄1号',
        location: { lng: 120.10145, lat: 30.24085 },
        rating: 4.9,
        cost: 75,
        open_time: '07:00-18:00',
        business_area: '灵隐景区',
        image_url: 'https://images.unsplash.com/photo-1547981609-4b6bfe67ca0b?auto=format&fit=crop&w=800&q=80',
        photos: ['https://images.unsplash.com/photo-1547981609-4b6bfe67ca0b?auto=format&fit=crop&w=800&q=80'],
      },
      {
        poi_id: 'B023B005HZ',
        name: '知味观·味庄(杨公堤店)',
        category: '地道美食',
        address: '西湖区杨公堤10-12号',
        location: { lng: 120.13385, lat: 30.23142 },
        rating: 4.7,
        cost: 110,
        open_time: '11:00-21:00',
        business_area: '花港观鱼',
        image_url: 'https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=800&q=80',
        photos: ['https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=800&q=80'],
      },
      {
        poi_id: 'B023B006HZ',
        name: '河坊街与南宋御街夜市',
        category: '历史街区',
        address: '上城区河坊街180号',
        location: { lng: 120.16832, lat: 30.24095 },
        rating: 4.6,
        cost: 55,
        open_time: '全天开放',
        business_area: '吴山广场',
        image_url: 'https://images.unsplash.com/photo-1508804185872-d7badad00f7d?auto=format&fit=crop&w=800&q=80',
        photos: ['https://images.unsplash.com/photo-1508804185872-d7badad00f7d?auto=format&fit=crop&w=800&q=80'],
      },
    ],
  },
};

const CITY_CENTERS: Record<string, Location> = {
  北京: { lng: 116.397428, lat: 39.90923 },
  上海: { lng: 121.473701, lat: 31.230416 },
  成都: { lng: 104.066541, lat: 30.572269 },
  西安: { lng: 108.94702, lat: 34.25943 },
  厦门: { lng: 118.089425, lat: 24.479833 },
  南京: { lng: 118.796877, lat: 32.060255 },
  重庆: { lng: 106.551556, lat: 29.563009 },
  苏州: { lng: 120.619585, lat: 31.299379 },
};

function getPresetForCity(city: string): CityPreset {
  const clean = city.replace(/市$/, '').trim() || '泉州';
  if (CITY_PRESETS[clean]) return CITY_PRESETS[clean];

  const base = CITY_CENTERS[clean] ?? CITY_PRESETS['泉州'].center;
  const mkLoc = (dLng: number, dLat: number): Location => ({
    lng: Number((base.lng + dLng).toFixed(6)),
    lat: Number((base.lat + dLat).toFixed(6)),
  });

  return {
    center: base,
    hotel: {
      name: `${clean}中心鼓楼漫心酒店`,
      address: `${clean}市核心历史文化街区18号`,
      location: mkLoc(-0.004, 0.003),
      price: 360,
      type: '舒适型酒店',
    },
    pois: [
      {
        poi_id: `MOCK_${clean}_1`,
        name: `${clean}历史博物院`,
        category: '室内博物馆',
        address: `${clean}市文化大道1号`,
        location: mkLoc(-0.012, 0.008),
        rating: 4.9,
        cost: 0,
        open_time: '09:00-17:00',
        business_area: '老城文化圈',
        image_url: 'https://images.unsplash.com/photo-1566127444979-b3d2b654e3d7?auto=format&fit=crop&w=800&q=80',
        photos: ['https://images.unsplash.com/photo-1566127444979-b3d2b654e3d7?auto=format&fit=crop&w=800&q=80'],
      },
      {
        poi_id: `MOCK_${clean}_2`,
        name: `${clean}老字号非遗食府`,
        category: '地道美食',
        address: `${clean}市老街66号`,
        location: mkLoc(-0.006, 0.004),
        rating: 4.7,
        cost: 68,
        open_time: '10:30-21:30',
        business_area: '老街美食圈',
        image_url: 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=800&q=80',
        photos: ['https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=800&q=80'],
      },
      {
        poi_id: `MOCK_${clean}_3`,
        name: `${clean}古城墙与钟鼓楼遗址`,
        category: '历史古建',
        address: `${clean}市中山路88号`,
        location: mkLoc(0.005, 0.002),
        rating: 4.8,
        cost: 45,
        open_time: '08:00-21:00',
        business_area: '钟楼商圈',
        image_url: 'https://images.unsplash.com/photo-1547981609-4b6bfe67ca0b?auto=format&fit=crop&w=800&q=80',
        photos: ['https://images.unsplash.com/photo-1547981609-4b6bfe67ca0b?auto=format&fit=crop&w=800&q=80'],
      },
      {
        poi_id: `MOCK_${clean}_4`,
        name: `${clean}烟火夜市小吃街`,
        category: '地道美食',
        address: `${clean}市南门步行街`,
        location: mkLoc(0.011, -0.006),
        rating: 4.7,
        cost: 50,
        open_time: '16:00-23:30',
        business_area: '南门夜市',
        image_url: 'https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=800&q=80',
        photos: ['https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=800&q=80'],
      },
      {
        poi_id: `MOCK_${clean}_5`,
        name: `${clean}山水园林风景区`,
        category: '自然风光',
        address: `${clean}市湖滨路102号`,
        location: mkLoc(0.022, 0.015),
        rating: 4.8,
        cost: 30,
        open_time: '07:30-18:00',
        business_area: '湖滨风景区',
        image_url: 'https://images.unsplash.com/photo-1599571234909-29ed5d1321d6?auto=format&fit=crop&w=800&q=80',
        photos: ['https://images.unsplash.com/photo-1599571234909-29ed5d1321d6?auto=format&fit=crop&w=800&q=80'],
      },
      {
        poi_id: `MOCK_${clean}_6`,
        name: `${clean}庭院茶叙·手工茶点`,
        category: '甜品茶歇',
        address: `${clean}市巷陌文创园12号`,
        location: mkLoc(0.016, 0.008),
        rating: 4.8,
        cost: 42,
        open_time: '10:00-22:00',
        business_area: '文创街区',
        image_url: 'https://images.unsplash.com/photo-1551024709-8f23befc6f87?auto=format&fit=crop&w=800&q=80',
        photos: ['https://images.unsplash.com/photo-1551024709-8f23befc6f87?auto=format&fit=crop&w=800&q=80'],
      },
    ],
  };
}

function haversineMeters(a: Location, b: Location): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

/** 生成贴近城市路网转折的多节点折线（模拟高德道路拐弯轨迹，避免僵硬直线） */
function buildMockRoadPath(from: Location, to: Location): Location[] {
  const dLng = to.lng - from.lng;
  const dLat = to.lat - from.lat;
  if (Math.abs(dLng) < 0.0001 && Math.abs(dLat) < 0.0001) {
    return [from, to];
  }
  return [
    from,
    { lng: Number((from.lng + dLng * 0.28).toFixed(6)), lat: Number((from.lat + dLat * 0.08).toFixed(6)) },
    { lng: Number((from.lng + dLng * 0.52).toFixed(6)), lat: Number((from.lat + dLat * 0.46).toFixed(6)) },
    { lng: Number((from.lng + dLng * 0.82).toFixed(6)), lat: Number((from.lat + dLat * 0.68).toFixed(6)) },
    { lng: Number((from.lng + dLng * 0.94).toFixed(6)), lat: Number((from.lat + dLat * 0.92).toFixed(6)) },
    to,
  ];
}

function buildSegmentsForPoints(points: Location[], mode: TransportMode): RouteSegment[] {
  const segments: RouteSegment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p1 = points[i];
    const p2 = points[i + 1];
    const straight = haversineMeters(p1, p2);
    const roadDist = Math.max(120, Math.round(straight * 1.28));
    const isPub = mode === 'subway' || mode === 'bus' || mode === 'transit';
    const speedMps = mode === 'walking' ? 1.25 : isPub ? 5.5 : 8.5;
    const duration = Math.max(120, Math.round(roadDist / speedMps));
    const mins = Math.max(2, Math.round(duration / 60));

    let instruction = `市区打车/自驾 ${(roadDist / 1000).toFixed(1)} 公里，约 ${mins} 分钟`;
    let steps: RouteSegment['steps'] = [
      {
        kind: 'driving',
        label: `打车/自驾 ${(roadDist / 1000).toFixed(1)}km`,
        distance: roadDist,
        duration,
      },
    ];

    if (mode === 'walking') {
      instruction = `沿街区步道步行 ${(roadDist / 1000).toFixed(1)} 公里（约 ${mins} 分钟）`;
      steps = [
        {
          kind: 'walk',
          label: `步行 ${(roadDist / 1000).toFixed(1)}km`,
          distance: roadDist,
          duration,
        },
      ];
    } else if (mode === 'subway' || mode === 'transit') {
      instruction = '乘坐 地铁1号线 → 换乘接驳步行';
      steps = [
        { kind: 'walk', label: '步行 260m', distance: 260, duration: 210 },
        {
          kind: 'subway',
          label: '地铁1号线',
          from_stop: '中心站 (A口进)',
          to_stop: '文化广场站 (C口出)',
          stop_count: 3,
        },
        { kind: 'walk', label: '步行 190m', distance: 190, duration: 160 },
      ];
    } else if (mode === 'bus') {
      instruction = '乘坐 旅游专线2路';
      steps = [
        { kind: 'walk', label: '步行 180m', distance: 180, duration: 145 },
        {
          kind: 'bus',
          label: '旅游专线2路',
          from_stop: '古城北门站',
          to_stop: '景区正门站',
          stop_count: 4,
        },
      ];
    }

    segments.push({
      from_index: i,
      to_index: i + 1,
      mode,
      distance: roadDist,
      duration,
      instruction,
      steps,
      path: buildMockRoadPath(p1, p2),
    });
  }
  return segments;
}

function addDaysStr(startDate: string, offset: number): string {
  const base = startDate ? new Date(`${startDate}T00:00:00`) : new Date();
  const safeBase = Number.isNaN(base.getTime()) ? new Date() : base;
  safeBase.setDate(safeBase.getDate() + offset);
  return safeBase.toISOString().slice(0, 10);
}

export async function mockCheckHealth(): Promise<HealthData> {
  return { ok: true, llm_ready: true, amap_ready: true };
}

export async function mockGetWeather(city: string): Promise<WeatherInfo[]> {
  const today = new Date().toISOString().slice(0, 10);
  const clean = city || '泉州';
  const templates = [
    { dw: '晴间多云', nw: '晴', dt: 23, nt: 15, wd: '东北风', wp: '≤3级' },
    { dw: '多云', nw: '阴', dt: 22, nt: 14, wd: '东风', wp: '3-4级' },
    { dw: '晴', nw: '多云', dt: 25, nt: 16, wd: '东南风', wp: '≤3级' },
    { dw: '小雨转多云', nw: '多云', dt: 20, nt: 13, wd: '北风', wp: '3-4级' },
  ];
  void clean;
  return templates.map((t, idx) => ({
    date: addDaysStr(today, idx),
    day_weather: t.dw,
    night_weather: t.nw,
    day_temp: t.dt,
    night_temp: t.nt,
    wind_direction: t.wd,
    wind_power: t.wp,
  }));
}

export async function mockCalculateRoute(req: RouteCalcRequest): Promise<RouteCalcData> {
  const segments = buildSegmentsForPoints(req.points, req.mode);
  return {
    total_distance: segments.reduce((acc, s) => acc + s.distance, 0),
    total_duration: segments.reduce((acc, s) => acc + s.duration, 0),
    segments,
  };
}

export async function mockSearchPois(query: POISearchQuery): Promise<POIItem[]> {
  const preset = getPresetForCity(query.city);
  const kw = query.keywords.trim().toLowerCase();
  const filtered = preset.pois.filter(
    (p) =>
      !kw ||
      p.name.toLowerCase().includes(kw) ||
      p.category.toLowerCase().includes(kw) ||
      p.address.toLowerCase().includes(kw)
  );
  const list = filtered.length > 0 ? filtered : preset.pois;
  return list.slice(0, query.limit ?? 10);
}

export async function mockGetPoiDetail(poiId: string): Promise<POIDetail> {
  for (const preset of Object.values(CITY_PRESETS)) {
    const hit = preset.pois.find((p) => p.poi_id === poiId);
    if (hit) return hit;
  }
  return {
    poi_id: poiId,
    name: '精选高德认证地点',
    category: '热门打卡点',
    address: '市中心核心历史文化街区',
    location: CITY_PRESETS['泉州'].center,
    rating: 4.8,
    cost: 35,
    tel: '0595-22380000',
    open_time: '08:30-21:00',
    business_area: '核心商圈',
    image_url: 'https://images.unsplash.com/photo-1547981609-4b6bfe67ca0b?auto=format&fit=crop&w=800&q=80',
    photos: [
      'https://images.unsplash.com/photo-1547981609-4b6bfe67ca0b?auto=format&fit=crop&w=800&q=80',
      'https://images.unsplash.com/photo-1508804185872-d7badad00f7d?auto=format&fit=crop&w=800&q=80',
    ],
  };
}

export async function mockCreateTripPlan(req: TripPlanRequest): Promise<TripPlan> {
  const city = req.city.trim() || '泉州';
  const preset = getPresetForCity(city);
  const daysCount = Math.min(14, Math.max(1, req.travel_days || 2));
  const weather = await mockGetWeather(city);
  const days: DayPlan[] = [];

  for (let d = 1; d <= daysCount; d++) {
    const sliceStart = ((d - 1) * 3) % preset.pois.length;
    const picked: POIDetail[] = [];
    for (let k = 0; k < Math.min(4, preset.pois.length); k++) {
      picked.push(preset.pois[(sliceStart + k) % preset.pois.length]);
    }

    const stops: StopItem[] = picked.map((poi, idx) => {
      const isMeal =
        poi.category.includes('美食') ||
        poi.category.includes('名菜') ||
        poi.category.includes('小吃') ||
        poi.category.includes('茶');
      const slots = ['09:00', '12:00', '14:30', '18:00'];
      return {
        id: `d${d}_s${idx + 1}`,
        poi_id: poi.poi_id,
        kind: isMeal ? 'meal' : 'attraction',
        meal_type: isMeal ? (idx <= 1 ? 'lunch' : 'dinner') : undefined,
        name: poi.name,
        address: poi.address,
        location: poi.location,
        start_time: slots[idx] ?? '16:00',
        visit_duration: isMeal ? 60 : 110,
        cost: poi.cost ?? 0,
        rating: poi.rating,
        image_url: poi.image_url,
        description: isMeal
          ? `本地高口碑必吃风味（${poi.business_area ?? city}顺路就餐，免绕路排队）`
          : `契合「${req.preferences.join('·') || '深度休闲'}」主题，路线顺畅不折返`,
      };
    });

    const mode: TransportMode =
      d === 1 && req.transportation === 'walking' ? 'walking' : req.transportation;

    days.push({
      day_index: d,
      date: addDaysStr(req.start_date, d - 1),
      description:
        d === 1
          ? `${city}古城核心街巷漫步与地道风味初体验`
          : `${city}人文古迹寻访与海岸/园林慢生活`,
      transportation: mode,
      hotel: {
        poi_id: `HOTEL_${city}_${d}`,
        name: preset.hotel.name,
        address: preset.hotel.address,
        location: preset.hotel.location,
        price_per_night: preset.hotel.price,
        rating: 4.8,
        type: req.accommodation || preset.hotel.type,
      },
      stops,
      route_segments: buildSegmentsForPoints(
        stops.map((s) => s.location),
        mode
      ),
    });
  }

  const totalAttractions = days
    .flatMap((d) => d.stops)
    .filter((s) => s.kind === 'attraction')
    .reduce((sum, s) => sum + s.cost, 0);
  const totalMeals = days
    .flatMap((d) => d.stops)
    .filter((s) => s.kind === 'meal')
    .reduce((sum, s) => sum + s.cost, 0);
  const totalHotels = days.reduce((sum, d) => sum + (d.hotel?.price_per_night ?? 0), 0);
  const totalTransport = daysCount * (req.transportation === 'driving' ? 120 : 35);

  return {
    plan_id: `plan_${Date.now()}`,
    city,
    start_date: req.start_date,
    end_date: addDaysStr(req.start_date, daysCount - 1),
    travel_days: daysCount,
    days,
    weather_info: weather,
    overall_suggestions: `${city}行程已按空间顺路原则编排，相邻站点车程/步行控制在合理区间；建议穿舒适步行鞋，热门老字号餐馆可错峰 30 分钟抵达。`,
    budget: {
      total_attractions: totalAttractions,
      total_hotels: totalHotels,
      total_meals: totalMeals,
      total_transportation: totalTransport,
      total: totalAttractions + totalHotels + totalMeals + totalTransport,
    },
    updated_at: new Date().toISOString(),
  };
}

export async function mockChatTripPlan(req: TripChatRequest): Promise<TripChatData> {
  const plan: TripPlan = JSON.parse(JSON.stringify(req.trip_plan)) as TripPlan;
  const targetDayIdx = req.active_day_index ?? 1;
  const day = plan.days.find((d) => d.day_index === targetDayIdx) ?? plan.days[0];
  const msg = req.message.trim();

  if (!day) {
    return {
      reply: '当前还没有可调整的行程天数，请先新建一份行程。',
      updated: false,
      trip_plan: plan,
    };
  }

  const preset = getPresetForCity(plan.city);

  if (msg.includes('步行') || msg.includes('打车') || msg.includes('自驾') || msg.includes('公交')) {
    const newMode: TransportMode = msg.includes('步行')
      ? 'walking'
      : msg.includes('公交')
        ? 'transit'
        : 'driving';
    day.transportation = newMode;
    day.route_segments = buildSegmentsForPoints(
      day.stops.map((s) => s.location),
      newMode
    );
    plan.updated_at = new Date().toISOString();
    return {
      reply: `已将第 ${day.day_index} 天的出行方式切换为「${
        newMode === 'walking' ? '步行' : newMode === 'transit' ? '公共交通' : '打车/自驾'
      }」，并重新计算了全天真实道路折线与分段耗时。`,
      updated: true,
      trip_plan: plan,
    };
  }

  if (msg.includes('删') && day.stops.length > 1) {
    const removed =
      (req.selected_stop_id
        ? day.stops.find((s) => s.id === req.selected_stop_id)
        : undefined) ?? day.stops[day.stops.length - 1];
    day.stops = day.stops.filter((s) => s.id !== removed.id);
    day.route_segments = buildSegmentsForPoints(
      day.stops.map((s) => s.location),
      day.transportation
    );
    plan.updated_at = new Date().toISOString();
    return {
      reply: `已从第 ${day.day_index} 天移除「${removed.name}」，并重算了剩余站点的衔接路线与预算。`,
      updated: true,
      trip_plan: plan,
    };
  }

  // 默认智能替换或加站（优先挑一个不在当天列表中的室内博物馆/茶馆/美食）
  const usedIds = new Set(day.stops.map((s) => s.poi_id));
  const candidate =
    preset.pois.find((p) => !usedIds.has(p.poi_id) && (msg.includes('室内') || msg.includes('博物') ? p.category.includes('博物') : true)) ??
    preset.pois[preset.pois.length - 1];

  const isMeal =
    candidate.category.includes('美食') ||
    candidate.category.includes('小吃') ||
    candidate.category.includes('茶');

  const newStop: StopItem = {
    id: `d${day.day_index}_s${Date.now().toString().slice(-4)}`,
    poi_id: candidate.poi_id,
    kind: isMeal ? 'meal' : 'attraction',
    meal_type: isMeal ? 'snack' : undefined,
    name: candidate.name,
    address: candidate.address,
    location: candidate.location,
    start_time: '15:30',
    visit_duration: isMeal ? 50 : 90,
    cost: candidate.cost ?? 0,
    rating: candidate.rating,
    image_url: candidate.image_url,
    description: `根据你的指令「${msg}」顺路补充的高口碑点位`,
  };

  if (msg.includes('换') && day.stops.length > 0) {
    const replaceIdx = req.selected_stop_id
      ? Math.max(0, day.stops.findIndex((s) => s.id === req.selected_stop_id))
      : day.stops.length - 1;
    const oldName = day.stops[replaceIdx].name;
    newStop.start_time = day.stops[replaceIdx].start_time;
    day.stops[replaceIdx] = newStop;
    day.route_segments = buildSegmentsForPoints(
      day.stops.map((s) => s.location),
      day.transportation
    );
    plan.updated_at = new Date().toISOString();
    return {
      reply: `已将第 ${day.day_index} 天的「${oldName}」替换为顺路的「${newStop.name}」，地图路线与总预算已同步更新。`,
      updated: true,
      trip_plan: plan,
    };
  }

  day.stops.push(newStop);
  day.route_segments = buildSegmentsForPoints(
    day.stops.map((s) => s.location),
    day.transportation
  );

  const totalAttractions = plan.days
    .flatMap((d) => d.stops)
    .filter((s) => s.kind === 'attraction')
    .reduce((sum, s) => sum + s.cost, 0);
  const totalMeals = plan.days
    .flatMap((d) => d.stops)
    .filter((s) => s.kind === 'meal')
    .reduce((sum, s) => sum + s.cost, 0);
  const totalHotels = plan.days.reduce((sum, d) => sum + (d.hotel?.price_per_night ?? 0), 0);
  plan.budget = {
    ...plan.budget,
    total_attractions: totalAttractions,
    total_meals: totalMeals,
    total_hotels: totalHotels,
    total: totalAttractions + totalMeals + totalHotels + plan.budget.total_transportation,
  };
  plan.updated_at = new Date().toISOString();

  return {
    reply: `已在第 ${day.day_index} 天顺路加入「${newStop.name}」（评分 ${newStop.rating ?? 4.8}），并重新绘制了当天真实道路连接线。`,
    updated: true,
    trip_plan: plan,
  };
}
