import {defineConfig} from "@playwright/test";
export default defineConfig({testDir:"./tests/browser",timeout:90000,workers:1,use:{browserName:"chromium",baseURL:"http://127.0.0.1:4173"},webServer:{command:"npm exec vite -- preview --host 127.0.0.1 --port 4173 --strictPort",url:"http://127.0.0.1:4173",reuseExistingServer:false}});
