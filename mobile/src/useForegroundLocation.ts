import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import * as Location from 'expo-location';
import { createLocationController, initialLocationState } from './location-controller';
import type { LocationAPI } from './location-controller';

const locationAPI: LocationAPI = {
  getPermission: () => Location.getForegroundPermissionsAsync(),
  requestPermission: () => Location.requestForegroundPermissionsAsync(),
  servicesEnabled: () => Location.hasServicesEnabledAsync(),
  watch: (onPosition, onError) => Location.watchPositionAsync({
    accuracy: Location.Accuracy.High,
    // Android's minimum distance filter can starve a stationary player of
    // fresh fixes while opening a chest. Keep the time filter and age gate.
    distanceInterval: Platform.OS === 'android' ? 0 : 3,
    timeInterval: 2_000,
    mayShowUserSettingsDialog: false,
  }, onPosition, onError),
};

export function useForegroundLocation() {
  const [location, setLocation] = useState(initialLocationState);
  const controller = useRef<ReturnType<typeof createLocationController> | null>(null);
  useEffect(() => {
    const current = createLocationController(locationAPI, setLocation);
    controller.current = current;
    current.setActive(AppState.currentState === 'active');
    const lifecycle = AppState.addEventListener('change', state => current.setActive(state === 'active'));
    return () => {
      lifecycle.remove();
      current.dispose();
      if (controller.current === current) controller.current = null;
    };
  }, []);
  const request = useCallback(() => controller.current?.request(), []);
  const currentFix = useCallback(() => {
    const snapshot = controller.current?.getSnapshot();
    return AppState.currentState === 'active' && snapshot?.phase === 'ready' ? snapshot.fix : null;
  }, []);
  return { ...location, request, currentFix };
}
