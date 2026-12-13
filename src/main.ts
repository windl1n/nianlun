import { createApp } from 'vue'
import App from './App.vue'
import './styles/index.css'
import { registerOffline } from './ui/offline'
createApp(App).mount('#treediary')
void registerOffline()
