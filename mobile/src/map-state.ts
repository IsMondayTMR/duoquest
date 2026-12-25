import type { LocationSnapshot } from './location-controller.ts';

export type MapStatus = 'loading' | 'ready' | 'error';
const loadMessages = {
  certificate: '无法验证地图服务的安全证书。请检查设备时间，或换用可信网络后重试。',
  access: '地图服务拒绝了访问请求。请联系开发者检查地图访问权限。',
  network: '暂时无法连接地图服务。请检查网络后重试。',
  timeout: '地图加载超时。请检查网络后重试。',
  unknown: '地图暂时无法加载，请稍后重试。',
};
type LoadIssue = keyof typeof loadMessages;
export type MapState = { attempt: number; status: MapStatus; message: string; issue?: LoadIssue };
export type MapAction =
  | { type: 'retry' }
  | { type: 'ready'; attempt: number }
  | { type: 'error'; attempt: number; issue: LoadIssue };

// Native errors may include URLs with credentials. Dispatch only the category.
export function mapLoadIssue(error: unknown): LoadIssue {
  if (typeof error !== 'string') return 'unknown';
  if (/certificate|certpathvalidator|trust anchor|ERR_CERT_|NSURLErrorDomain Code=-120[1-4]/i.test(error)) return 'certificate';
  if (/\b(?:http(?:\/\d(?:\.\d)?)?|status(?: code)?|response code)[: =]+(?:401|403)\b|\b(?:unauthorized|forbidden)\b/i.test(error)) return 'access';
  if (/timed? ?out|timeout/i.test(error)) return 'timeout';
  if (/UnknownHost|unable to resolve host|ENOTFOUND|network is unreachable|connection refused|offline/i.test(error)) return 'network';
  return 'unknown';
}

export const initialMapState: MapState = {
  attempt: 0,
  status: 'loading',
  message: '',
};

// The spoken action changes as the same arrow requests, retries or recenters.
export function locationControl(location: LocationSnapshot, following: boolean) {
  const busy = location.phase === 'requesting' || location.phase === 'locating';
  const tracking = location.phase === 'ready' && !!location.fix && following;
  const label = busy ? '正在定位' :
    location.phase === 'denied' && !location.canAskAgain ? '打开应用设置' :
    location.phase === 'ready' ? (tracking ? '重新定位' : '回到当前位置') :
    location.phase === 'idle' ? '使用我的位置' : '重试定位';
  return { busy, tracking, label };
}

// Native callbacks from an unmounted map must not change a newer attempt.
export function mapReducer(state: MapState, action: MapAction): MapState {
  if (action.type === 'retry') {
    return { attempt: state.attempt + 1, status: 'loading', message: '' };
  }
  if (action.attempt !== state.attempt) return state;
  if (action.type === 'error') {
    // Several sources can fail for one map. Keep the most specific diagnosis.
    if (state.issue === 'certificate' ||
        (state.issue === 'access' && action.issue !== 'certificate') ||
        (state.issue && action.issue === 'unknown')) return state;
    return { ...state, status: 'error', issue: action.issue, message: loadMessages[action.issue] };
  }
  // A later map-loaded callback must not hide an error from the same native map.
  if (state.status !== 'loading') return state;
  return { ...state, status: 'ready', message: '' };
}

export function publicMapboxToken(value: string | undefined): string | null {
  const token = value?.trim();
  if (!token?.startsWith('pk.') || /REPLACE|YOUR_|placeholder/i.test(token)) {
    return null;
  }
  return token.length > 3 ? token : null;
}
