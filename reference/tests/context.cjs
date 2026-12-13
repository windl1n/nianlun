const path=require('node:path'),fs=require('node:fs');
const knownChrome='C:/Program Files/Google/Chrome/Application/chrome.exe';
const executablePath=process.env.CHROME_BIN||(fs.existsSync(knownChrome)?knownChrome:undefined);
const snapshot=path.join(__dirname,'../index.html');
const shots=path.resolve(process.env.NIANLUN_SHOTS||path.join(__dirname,'../test-results'));
fs.mkdirSync(shots,{recursive:true});
const setTestDate=page=>page.clock.install({time:new Date('2026-12-13T15:00:00+08:00')});
module.exports={executablePath,snapshot,shots,setTestDate};
