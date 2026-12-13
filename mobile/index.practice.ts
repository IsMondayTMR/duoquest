// Only the separate Android emulator build uses this entry. No Supabase client.
import { registerRootComponent } from 'expo';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createApp } from './App';
import { createPracticeService } from './src/practice-service';

registerRootComponent(createApp(createPracticeService(AsyncStorage)));
