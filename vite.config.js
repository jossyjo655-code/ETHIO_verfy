import { defineConfig, loadEnv } from 'vite';
import tailwind from '@tailwindcss/vite';
export default defineConfig(({mode})=>{
  const env = loadEnv(mode,process.cwd(),['PORT']);
  const api = `http://127.0.0.1:${env.PORT || 3001}`;
  return {plugins:[tailwind()],server:{proxy:{'/api':api}}};
});

