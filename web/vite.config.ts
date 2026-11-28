import { defineConfig } from "vite";
const headers={"Cross-Origin-Opener-Policy":"same-origin","Cross-Origin-Embedder-Policy":"require-corp"};
export default defineConfig({server:{port:5173,headers},preview:{headers}});
