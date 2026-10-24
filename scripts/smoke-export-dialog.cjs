const assert=require('node:assert/strict');
const {chromium}=require(process.env.DG_PLAYWRIGHT_MODULE || 'playwright');
const {mkdirSync,readFileSync}=require('node:fs');
const {join}=require('node:path');
const {tmpdir}=require('node:os');
(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.DG_CHROMIUM_PATH});try{
const base=process.env.DG_SMOKE_URL || 'http://127.0.0.1:8787';
const target=new URL(base);assert(target.protocol==='http:' && ['127.0.0.1','localhost'].includes(target.hostname) && target.pathname==='/', 'Use an isolated local Worker for this smoke test.');
const out=process.env.DG_SMOKE_OUTPUT || join(tmpdir(),'dg-export-smoke');mkdirSync(out,{recursive:true});
const context=await browser.newContext({baseURL:base,viewport:{width:1280,height:900}}),page=await context.newPage();const errors=[],requests=[];page.on('console',m=>{if(m.type()==='error')console.log('CONSOLE',m.text())});page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE_ERROR',e.message)});page.on('request',r=>{if(r.url().endsWith('/api/export-preview')||r.url().endsWith('/api/export-file'))requests.push(JSON.parse(r.postData()));});
await context.request.post('/auth/dev',{headers:{origin:base},form:{return:'/editor'}});await page.goto('/editor');await page.locator('.export-button').click();await page.locator('[data-export="preset"]').click();const dialog=page.getByRole('dialog',{name:'Export for…'});await dialog.waitFor({timeout:10000}).catch(async e=>{console.log((await page.locator('body').innerText()).slice(-5000));await page.screenshot({path:join(out,'export-failed.png')});throw e});await page.getByText('Ready to download.',{exact:true}).waitFor();
assert.equal(await dialog.getByRole('checkbox',{name:'Include editable source'}).isChecked(),false);
await dialog.getByRole('combobox',{name:'Destination',exact:true}).selectOption('github-readme-dark');await dialog.getByRole('combobox',{name:'File format',exact:true}).selectOption('svg');await page.getByText('Ready to download.',{exact:true}).waitFor();
const downloadEvent=page.waitForEvent('download');await dialog.getByRole('button',{name:'Download',exact:true}).click();const download=await downloadEvent;await download.saveAs(join(out,'dialog-github.svg'));const svg=readFileSync(join(out,'dialog-github.svg'),'utf8');assert(svg.includes('<svg'));assert(!svg.includes('dg-source'));assert(requests.every(r=>r.source===false));
for(const width of [390,320]){await page.setViewportSize({width,height:844});assert(await dialog.evaluate(e=>e.scrollWidth<=e.clientWidth),`dialog horizontal overflow ${width}`);const buttons=dialog.locator('.export-dialog-actions button');const heights=await buttons.evaluateAll(es=>es.map(e=>e.getBoundingClientRect().height));assert.equal(heights[0],heights[1]);await page.screenshot({path:join(out,`export-dialog-${width}.png`)});}
await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});assert(await page.locator('.export-button').evaluate(e=>e===document.activeElement),'Focus returns to Export');assert.equal(errors.length,0,errors.join('\n'));console.log(JSON.stringify({dialogDownload:true,sourceOff:true,mobileWidths:[390,320],matchingButtons:true,escapeCloses:true,requestCount:requests.length,pageErrors:errors,passed:true}));
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
