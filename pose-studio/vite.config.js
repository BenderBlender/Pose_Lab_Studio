import {defineConfig} from 'vite';
import {assistantPlugin} from './assistant-server.js';
import {unimatePlugin} from './unimate-server.js';
import {assetPlugin} from './asset-server.js';
export default defineConfig({plugins:[assistantPlugin(),unimatePlugin(),assetPlugin()],server:{host:'127.0.0.1',port:5173,strictPort:true,watch:{ignored:['**/public/library/**','**/release/**','**/.desktop-app/**']}}});
