import { registerRootComponent } from 'expo';
import { createApp } from './App';
import { cloudAdventure } from './src/supabase';

registerRootComponent(createApp(cloudAdventure));
