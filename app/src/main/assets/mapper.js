(function(){
/* ===== investigation tidy-up: shared by the PDF import, the Excel import and the Clean-up tool ===== */
/* what to leave out of Special Investigations: RBC count, basophils, AEC/ANC and the lab's CONTROL values for PT / aPTT */
function X4Skip(name){
  var n=String(name||"").trim();
  if(/^SAMPLE NO\b/i.test(n))return true;
  if(/^(Total\s+)?(RBC|Red Blood Cell)( Count)?$/i.test(n))return true;      /* plain blood RBC count only: a CSF / fluid "RBC Count (10^3/µL)" is kept */
  if(/^Basophils?(\s*%)?$/i.test(n))return true;
  if(/Absolute Eosinophil|\(AEC\)|^AEC$|Absolute Neutrophil|\(ANC\)|^ANC$/i.test(n))return true;
  if(/\bcontrol\b/i.test(n)&&/\b(PT|A?PTT|PTTK|APTTK)\b/i.test(n))return true;
  return false;
}
function X4Typo(t){return String(t==null?"":t).replace(/\bSPEIFIC\b/g,"SPECIFIC").replace(/\b([Ss])peific\b/g,"$1pecific")}
/* ---- urine routine & microscopy: colour, appearance, specific gravity, pH, counts, then only the abnormal strip results ---- */
var X4RD=/^(neg(?:ative)?|norm(?:al)?|pos(?:itive)?|trace|nil|absent|present|\(\+\)|\+{1,4}|\+\/-|\d\+)$/i;
var X4NORM=/^(neg(?:ative)?|norm(?:al)?|nil|absent)$/i;
var X4URN=[["col",/^colou?r$/i],["app",/^appearance$/i],["sg",/^sp[a-z]*ic\s+gravity$/i],["ph",/^ph$/i],
  ["bil",/^bilirubin$/i],["uro",/^uri?o?bilinogen$/i],["ket",/^ketones?$/i],["asc",/^ascorbic\s+acid$/i],["glu",/^glucose$/i],["pro",/^protein$/i],["nit",/^nitrites?$/i],["bld",/^blood$/i],["leu",/^leu[ck]ocytes?$/i],["chy",/^chyle$/i],
  ["rbc",/^rbcs?$/i],["wbc",/^wbcs?$/i],["bac",/^bacteria(\s*\([^)]*\))?$/i],["yea",/^yeast(\s+cells?)?$/i],["sq",/^squamous(\s+epithelial)?(\s+cells?)?$/i],["nsq",/^non[- ]?squamous(\s+epithelial)?(\s+cells?)?$/i],["muc",/^mucus$/i],["cas",/^casts?$/i],["cry",/^crystals?$/i]];
var X4STRIP={bil:"bilirubin",uro:"urobilinogen",ket:"ketones",asc:"ascorbic acid",glu:"glucose",pro:"protein",nit:"nitrites",bld:"blood",leu:"leucocytes",chy:"chyle"};
var X4MICRO={rbc:"RBCs",wbc:"WBCs",yea:"yeast",sq:"squamous epithelial cells",nsq:"non-squamous epithelial cells",muc:"mucus",cas:"casts",cry:"crystals"};
function X4UrineKey(test,result){
  var t=String(test||"").replace(/\s+/g," ").trim().replace(/[:.]+$/,""),r=String(result==null?"":result).trim(),name=t,read=r;
  /* the lab prints the strip reading inside the test name ("Nitrites pos", "Bilirubin neg", "Ketones (+)"); the result column then holds the reference */
  var m=/^(.*?)\s+(neg(?:ative)?|norm(?:al)?|pos(?:itive)?|trace|\(\+\)|\+{1,4})$/i.exec(t);
  if(m){name=m[1].trim();read=m[2]}
  for(var i=0;i<X4URN.length;i++)if(X4URN[i][1].test(name))return{key:X4URN[i][0],name:name,read:read};
  return null;
}
function X4Urine(items){
  var phys={},strip=[],micro=[],idx={},core=0,n=0;
  items.forEach(function(it){
    var k=X4UrineKey(it.test,it.result);if(!k)return;
    var key=k.key,val=String(it.result==null?"":it.result).trim();
    if(key==="col"||key==="app"){if(!val)return;phys[key]=val;idx[it.i]=1;core++;return}
    if(key==="sg"||key==="ph"){if(isNaN(parseFloat(val)))return;phys[key]=val;idx[it.i]=1;core++;return}
    if(X4STRIP[key]){if(!X4RD.test(k.read))return;strip.push(k);idx[it.i]=1;n++;return}
    if(!val)return;
    micro.push({key:key,name:k.name,val:val,unit:String(it.unit||"").trim()});idx[it.i]=1;n++;
  });
  if(core<2||n<3)return null;
  var p1=[];
  if(phys.col)p1.push(phys.col.replace(/^(pale|light|dark|deep|straw)(yellow|amber|red|brown|orange)$/i,"$1 $2").toLowerCase());
  if(phys.app)p1.push(phys.app.toLowerCase());
  if(phys.sg)p1.push("specific gravity "+phys.sg);
  if(phys.ph)p1.push("pH "+phys.ph);
  var p2=micro.map(function(m){var nm=X4MICRO[m.key]||m.name.toLowerCase().replace(/^bacteria/,"bacteria");return nm+" "+(/^nil$/i.test(m.val)?"nil":m.val)+(m.unit?" "+m.unit:"")});
  var abn=[];strip.forEach(function(k){if(!X4NORM.test(k.read))abn.push(X4STRIP[k.key]+" "+(/^pos(itive)?$/i.test(k.read)?"positive":/^[a-z]/i.test(k.read)?k.read.toLowerCase():k.read))});
  var p3=abn.length?"abnormal: "+abn.join(", "):(strip.length?"strip negative":"");
  return{text:"Urine routine: "+[p1.join(", "),p2.join(", "),p3].filter(Boolean).join("; "),idx:idx};
}
function X4UrineFromRows(rows,used){
  var items=[];rows.forEach(function(r,i){if(!used[i])items.push({i:i,test:r.test,result:r.result,unit:r.unit})});
  return X4Urine(items);
}
/* ---- culture notes: say only what the report says ("Sterile at 48 hours", "Blood culture is sterile after 5 days of aerobic incubation") ---- */
function X4CultNote(txt){
  var t=String(txt==null?"":txt).replace(/\s+/g," ").trim();if(!t)return t;
  var out=[],haveSterile=false,sterIdx=-1;
  t.split(/;\s+/).forEach(function(part){
    var p=part.replace(/^Comment\s*[:–-]\s*/i,"").trim();
    p=p.replace(/\s*\bHowever\b.*$/i,"").trim();                                                    /* "However, the bottle will be incubated for five days ... updated subsequently" */
    p=p.replace(/\s+(?:by\s+|using\s+|in\s+)?(?:the\s+)?automated\s+blood[\s-]*culture\s+system\.?/i,"").trim();
    var h=/^(STERILE AT\s+\d+\s*(?:hours?|hrs?|days?))\b[\s:.-]*(.*)$/i.exec(p),extra="";
    if(h&&h[1]===h[1].toUpperCase()){extra=h[2].trim();if(/^Blood culture\b.*\b(sterile|no growth)\b/i.test(extra)){p=extra;extra=""}else p=h[1]}
    if(p.length>3&&p===p.toUpperCase()&&/[A-Z]{3}/.test(p)){p=p.toLowerCase();p=p.charAt(0).toUpperCase()+p.slice(1)}
    p=p.replace(/[.\s]+$/,"");
    [p,extra].forEach(function(q,qi){
      q=String(q||"").replace(/[.\s]+$/,"");if(!q)return;
      var ster=/\bsterile\b|no growth/i.test(q);
      if(ster&&haveSterile){if(/^Blood culture\b/i.test(q)&&!/^Blood culture\b/i.test(out[sterIdx]))out[sterIdx]=q;return}                       /* the header and the sentence say the same thing: keep the first */
      if(qi===1&&ster)return;
      if(ster){haveSterile=true;sterIdx=out.length}out.push(q);
    });
  });
  return out.join("; ");
}
/* ---- text-level tidy of an already-saved Special Investigations entry (used by the Clean-up tool) ---- */
function X4TidyInv(inv){
  var src=String(inv.special_inv||""),notes=[],lft=Object.assign({},inv.lft||{}),moved=0;
  if(!src.trim())return{text:src,lft:inv.lft,notes:notes,changed:false};
  var raw=src.split(/\s*•\s*|\s*\n+\s*/).map(function(x){return x.trim()}).filter(Boolean);
  var COAG="(?:PT|A?PTT?K?)",unit="\\s*(?:seconds?|secs?|s)?";
  var reCtl=new RegExp("^CONTROL\\s*\\(\\s*"+COAG+"\\s*\\)\\s*:?\\s*\\d[\\d.]*"+unit+"$","i"),
      reTest=new RegExp("^TEST\\s*\\(\\s*("+COAG+")\\s*\\)\\s*:?\\s*(\\d[\\d.]*)"+unit+"$","i"),
      reExtra=/^(?:(?:Total\s+)?(?:RBC|Red Blood Cell)\s+Count|Basophils?(?:\s*%)?|Absolute\s+(?:Eosinophil|Neutrophil)\s+Count(?:\s*\((?:AEC|ANC)\))?)\s*:?\s*[<>]?\d[\d.,]*\s*[%A-Za-zµ\/^0-9.]*$/i;
  var nExtra=0,nCtl=0,items=[];
  raw.forEach(function(it){
    var keep=[];
    it.split(/;\s+/).forEach(function(part){
      var p=part.trim();if(!p)return;
      if(reCtl.test(p)){nCtl++;return}
      var m=reTest.exec(p);
      if(m){var box=/^PT$/i.test(m[1])?"pt":"aptt",cur=String(lft[box]==null?"":lft[box]).trim();
        if(!cur){lft[box]=m[2];moved++;notes.push("moved TEST ("+(box==="pt"?"PT":"aPTT")+") "+m[2]+" into the "+(box==="pt"?"PT":"APTT")+" box");return}
        if(parseFloat(cur)===parseFloat(m[2]))return;
        keep.push(p);return}
      if(reExtra.test(p)){nExtra++;return}
      keep.push(p);
    });
    if(keep.length)items.push(keep.join("; "));
  });
  if(nCtl)notes.push("removed "+nCtl+" CONTROL value"+(nCtl===1?"":"s")+" for PT / aPTT (lab reference, not the patient's)");
  if(nExtra)notes.push("removed "+nExtra+" RBC count / basophil / AEC entr"+(nExtra===1?"y":"ies"));
  /* urine routine written as one line per test */
  var pairs=[];items.forEach(function(it,i){var m=/^([^:]{2,40}):\s*(.*)$/.exec(it);if(m)pairs.push({i:i,test:m[1],result:m[2],unit:""})});
  var ur=X4Urine(pairs);
  if(ur){var first=-1,out=[];items.forEach(function(it,i){if(ur.idx[i]){if(first<0){first=out.length;out.push(ur.text)}}else out.push(it)});items=out;notes.push("urine routine shortened to colour, appearance, specific gravity, pH, counts and abnormal strip results")}
  var fixed=items.map(X4Typo);if(fixed.join("")!==items.join("")){items=fixed;notes.push("corrected the spelling of specific gravity")}
  var text=items.join(" • "),changed=text!==raw.join(" • ");
  return{text:changed?text:src,lft:moved?lft:inv.lft,notes:notes,changed:changed};
}

/* ---- body-fluid reports (CSF / pleural / ascitic ... cell counts and chemistry): never CBC/RFT/LFT boxes, always one concise line ---- */
function X4FluidName(s){var m=/\b(CSF|cerebro\s*spinal(?: fluid)?|pleural|ascitic|peritoneal|synovial|pericardial|BAL|bronchoalveolar|aspirate)\b/i.exec(s||"");if(!m)return"";var w=m[1].toLowerCase();return/^(csf|cerebro)/.test(w)?"CSF":/^bal|bronch/.test(w)?"BAL":w.charAt(0).toUpperCase()+w.slice(1)}
function X4FluidRows(rows,title){
  var cells=rows.some(function(r){return/^(Mononuclear|Polymorphonuclear) Cells\b|^Total Nucleated Cells\b/i.test(String(r.test||"").trim())});
  var fname=X4FluidName(title);
  if(!cells)return"";
  var order=[],map={},units={};
  rows.forEach(function(r){
    var t=String(r.test||"").trim(),v=String(r.result||"").trim();if(!t||!v)return;
    var um=/\(([^()]*)\)\s*$/.exec(t),u=um?um[1].trim():String(r.unit||"").trim(),base=(um?t.slice(0,um.index):t).trim();
    var isPct=u==="%"||/%\s*$/.test(t);
    base=base.replace(/%\s*$/,"").trim();
    var key=base.toLowerCase();
    var nice=base.replace(/^WBC Count$/i,"WBC").replace(/^RBC Count$/i,"RBC").replace(/^Polymorphonuclear Cells$/i,"polymorphs").replace(/^Mononuclear Cells$/i,"mononuclear cells").replace(/^Total Nucleated Cells$/i,"total nucleated cells");
    if(!map[key]){map[key]={n:nice,abs:"",pct:"",u:""};order.push(key)}
    var o=map[key];if(isPct)o.pct=v;else{if(/10\^3|10³/.test(u)&&!isNaN(parseFloat(v))){v=String(Math.round(parseFloat(v)*1e5)/100);u="cells/\u00b5L"}o.abs=v;o.u=u}
  });
  var us={};order.forEach(function(k){if(map[k].u)us[map[k].u]=1});
  var ul=Object.keys(us),uni=ul.length===1?ul[0].replace(/10\^3/g,"×10³"):"";
  var parts=order.map(function(k){var o=map[k],s=o.n+" "+(o.abs||(o.pct?o.pct+"%":""));if(o.abs&&o.pct)s+=" ("+o.pct+"%)";if(o.abs&&!uni&&o.u)s+=" "+o.u;return s});
  if(!parts.length)return"";
  return(fname||"Fluid")+(cells?" cell count":"")+": "+parts.join(", ")+(uni?" ("+uni+")":"");
}


var X3Ut={cbc:{hb:[0,1e9],tlc:[0,1e9],plt:[0,1e9],hct:[0,1e9],mcv:[0,1e9],mch:[0,1e9],mchc:[0,1e9],rdw:[0,1e9],retic:[0,1e9]},rft:{urea:[2,600],creat:[.02,30],na:[100,190],k:[1.5,10],ca:[3,20],po4:[.5,15],mg:[.3,6]},lft:{tb:[.05,60],db:[0,40],pro:[1,12],alb:[.5,7],ast:[2,2e4],alt:[2,2e4],alp:[10,5e3],ggt:[1,3e3],pt:[5,150],inr:[.5,15],aptt:[10,300]},abg:{ph:[6.5,8],po2:[10,700],pco2:[5,200],hco3:[2,60],na:[100,190],k:[1.5,10],cl:[60,150],lac:[.1,40]}};
var X3Bt=[["rft","urea",/^(Blood |Serum )?Urea\b(?!.*Nitrogen)|^Urea$/i],["rft","creat",/^(Serum )?Creatinine$/i],["rft","na",/^(Serum )?Sodium$/i],["rft","k",/^(Serum )?Potassium$/i],["rft","ca",/^(Serum |Total )?Calcium$/i],["rft","po4",/^(Inorganic )?Phosph(o|a)r(o|u)us$|^Phosphate$/i],["rft","mg",/^(Serum )?Magnesium$/i],["lft","tb",/^(Serum )?(Total )?Bilirubin(,? Total)?$|^Total Bilirubin$/i],["lft","db",/^(Direct|Conjugated) Bilirubin$|^Bilirubin,? Direct$/i],["lft","pro",/^(Total|Serum) Protein$|^Protein,? Total$/i],["lft","alb",/^(Serum )?Albumin$/i],["lft","ast",/^(AST|SGOT)\b|Aspartate (amino)?transaminase|Aspartate Aminotransferase/i],["lft","alt",/^(ALT|SGPT)\b|Alanine (amino)?transaminase|Alanine Aminotransferase/i],["lft","alp",/^(ALP|Alkaline Phosphatase)\b/i],["lft","ggt",/^(GGT|Gamma[- ]?Glutamyl ?Transferase)\b/i],["lft","pt",/^(Prothrombin Time|PT)\b(?!.*(?:INR|control))|^(?:Test|Patient)\s*\(\s*PT\s*\)|^PT\s*[-–(]?\s*(?:Test|Patient)\)?$|^(?:Test|Patient)\s*[-–:]?\s*PT$/i],["lft","inr",/^INR$|^PT[- ]?INR$|International\s*Normali[sz]ed\s*Ratio/i],["lft","aptt",/^(?:A?PTT|PTTK|APTTK)\b(?!.*control)|Activated Partial Thromboplastin(?!.*control)|^(?:Test|Patient)\s*\(\s*(?:A?PTT|PTTK|APTTK)\s*\)|^(?:A?PTT|PTTK)\s*[-–(]?\s*(?:Test|Patient)\)?$|^(?:Test|Patient)\s*[-–:]?\s*(?:A?PTT|PTTK)$/i]];
var X3Ht=[["ph",/^pH$/i],["pco2",/^(p|pa)\s*C\s*[O0o]\s*[2₂,]$|^PCO2$|^PaCO2$/i],["po2",/^(p|pa)\s*[O0o]\s*[2₂,]$|^PO2$|^PaO2$/i],["hco3",/^c?\s*HCO\s*3[-−]?$|^Bicarbonate$|^HCO₃/i],["na",/^c?Na\+?$/i],["k",/^c?K\+?$/i],["cl",/^c?Cl[-−]?$/i],["lac",/^c?\s*(Lactate|Lac)\b/i]];
var X3Cb=[["hb",/^(Hemoglobin|Haemoglobin)\b|^HGB$|^Hb$/i],["tlc",/^WBC( Count)?$|^Total (Leukocyte|WBC|Leucocyte) Count|^TLC\b|^Leuc?kocytes?$/i],["plt",/^Platelets?( Count)?$|^PLT$/i],["neu",/^Neutrophils?(\s*%)?$/i],["lym",/^Lymphocytes?(\s*%)?$/i],["mono",/^Monocytes?(\s*%)?$/i],["eos",/^Eosinophils?(\s*%)?$/i],["hct",/^(Hematocrit|Haematocrit|HCT|PCV|Packed Cell Volume)\b/i],["mcv",/^(MCV|Mean Corp\w* Volume)\b/i],["mchc",/^MCHC\b|^Mean Corp\w* H\w*moglobin Conc/i],["mch",/^(MCH|Mean Corp\w* H\w*moglobin(?!\s*Conc))(\s*\(MCH\))?$/i],["rdw",/^(RDW([- ]?CV)?|Red (Blood )?Cell Distribution Width(\s*\(?(RDW)?[- ]?CV\)?)?)$/i],["retic",/^Retic(ulocyte)?s?( Count)?( ?%)?(\s*\(.*\))?$/i]];
var X3BoilerRe=/\s*INCOMPLETE\s+FORM\s+FILLING(\s+DIAGNOSIS)?\s*[-–:]*\s*(Kindly\s+mention\s+the\s+diagnosis\s+in\s+(the\s+)?requisition\s+form\.?)?/gi;
function X3Clean(t){return String(t==null?"":t).replace(X3BoilerRe," ").replace(/\s{2,}/g," ").trim()}
function X3Num(s){var t=/-?\d+(\.\d+)?/.exec(String(s==null?"":s).replace(/,/g,""));return t?parseFloat(t[0]):NaN}
function X3Fmt(n){return(Math.round(1e3*n)/1e3).toString()}
function X3Indian(n){var t=String(Math.round(n)),a=/^(-?)(\d{4,})$/.exec(t);if(!a)return t;var r=a[2];return a[1]+r.slice(0,-3).replace(/\B(?=(\d{2})+(?!\d))/g,",")+","+r.slice(-3)}
function X3InvValues(rows,title,spec0,panel0){
  rows=rows.map(function(r){var t=X3Clean(r.test),x=X3Clean(r.result);return Object.assign({},r,{test:t,result:x,_drop:(!t&&String(r.test||"").trim())||(!x&&X3BoilerRe.test(String(r.result||""))&&!(X3BoilerRe.lastIndex=0))})}).filter(function(r){return!r._drop&&(r.test||r.result)});
  var spec=X4Spec(spec0,title,rows),gen=[],long=[];var fl4=X4FluidRows(rows,title)||X4Mtb(rows,title,spec,panel0)||X4VirusRows(rows,title,spec,panel0);if(fl4)return{values:{},other:[fl4]};
  var manIdx=-1;rows.forEach(function(r,i){if(manIdx<0&&/platelet|\bPLT\b/i.test(r.test)&&/manual/i.test(r.test)&&!isNaN(X3Num(r.result)))manIdx=i});
  var v={cbc:{},rft:{},lft:{},abg:{}},used={},find=function(re){for(var i=0;i<rows.length;i++){if(used[i])continue;var r=rows[i];var tn=String(r.test||"").trim().replace(/[:.]+$/,"");if((re.test(tn)||re.test(tn.replace(/\s*\([^)]*\)\s*/g," ").replace(/\s+(test|serum|plasma|level|count)$/i,"").trim()))&&!isNaN(X3Num(r.result))){used[i]=1;return r}}return null};
  var ok=function(g,k,n){var rg=X3Ut[g]&&X3Ut[g][k];return!rg||(n>=rg[0]&&n<=rg[1])};
  if(manIdx>=0)used[manIdx]=1;
  var cb={};X3Cb.forEach(function(p){cb[p[0]]=find(p[1])});
  var count=function(r,wantK){var n=X3Num(r.result),u=String(r.unit||"");if(/lakh|lac/i.test(u))return n*1e5;if(/10\^?3|10³|thou|\bk\b|x\s*10\^?3/i.test(u))return n*1e3;return wantK?(n<500?n*1e3:n):(n<5e3?n*1e3:n)};
  if(cb.hb){var n=X3Num(cb.hb.result);if(ok("cbc","hb",n))v.cbc.hb=X3Fmt(n);else used[rows.indexOf(cb.hb)]=0}
  if(cb.tlc){var t=count(cb.tlc,true);if(ok("cbc","tlc",t))v.cbc.tlc=X3Indian(t);else used[rows.indexOf(cb.tlc)]=0}
  if(cb.plt){var pl=count(cb.plt,false);if(ok("cbc","plt",pl))v.cbc.plt=X3Indian(pl);else used[rows.indexOf(cb.plt)]=0}
  if(cb.neu||cb.lym){v.cbc.nl=[cb.neu,cb.lym,cb.mono,cb.eos].map(function(r){return r?X3Fmt(X3Num(r.result)):"—"}).join("/")}
  ["hct","mcv","mchc","mch","rdw","retic"].forEach(function(k){if(cb[k]){var n=X3Num(cb[k].result);if(ok("cbc",k,n))v.cbc[k]=X3Fmt(n);else used[rows.indexOf(cb[k])]=0}});
  var manNote=[];
  if(manIdx>=0){var mr=rows[manIdx],mp=count(mr,false);if(!cb.plt||!v.cbc.plt){if(ok("cbc","plt",mp)){v.cbc.plt=X3Indian(mp);manNote.push("Platelet count is manual")}else used[manIdx]=0}else{manNote.push("Platelets (manual): "+X3Indian(mp));}}
  X3Bt.forEach(function(p){var r=find(new RegExp(p[2].source,p[2].flags));if(r){var n=X3Num(r.result);if(ok(p[0],p[1],n))v[p[0]][p[1]]=X3Fmt(n);else used[rows.indexOf(r)]=0}});
  var ab={},abIdx=[];X3Ht.forEach(function(p){var r=find(p[1]);if(r){var i=rows.indexOf(r),n=X3Num(r.result);if(ok("abg",p[0],n)){ab[p[0]]=X3Fmt(n);abIdx.push(i)}else used[i]=0}});
  var ctx=/blood\s*gas|\bABG\b|\bVBG\b|\bCBG\b|arterial|venous|acid.?base/i.test(title||"");
  if(ab.ph&&(ab.pco2||ctx)){ab.type=/\bVBG\b|venous/i.test(title||"")?"VBG":/\bCBG\b|capillary/i.test(title||"")?"CBG":"ABG";v.abg=ab}
  else abIdx.forEach(function(i){used[i]=0});   /* not a blood gas: keep those rows as text */
  var other=manNote.slice();
  var ur=X4UrineFromRows(rows,used),urDone=false;
  rows.forEach(function(r,i){
    if(ur&&ur.idx[i]){if(!urDone){other.push(ur.text);urDone=true}return}
    if(!used[i]&&!X4Skip(String(r.test||"").trim())){var nm=X4Typo(String(r.test||"").trim()).replace(/\s*\bOther Fluids?\b/i,"").replace(/\s+by\s+(?:ELISA|eCLIA|ELFA)\b/i,"");if(spec==="CSF")nm=nm.replace(/\s*\bCSF\b\s*/i," ").replace(/\s{2,}/g," ").trim();var rs=String(r.result||"").trim(),it=(/^Peripheral smear$/i.test(nm)?nm+": "+rs:/[A-Za-z]{3,}/.test(rs)?nm+" \u2013 "+rs:nm+" "+rs+(r.unit?" "+r.unit:""))+(r.flag?" ("+r.flag+")":"");if(/;/.test(it)||it.length>90)long.push(it);else gen.push(it)}});
  var hd=spec&&spec!=="Blood"?spec+" \u2013 ":"";
  if(gen.length)other.push(hd+gen.join("; "));
  long.forEach(function(t){other.push(hd+t)});
  ["cbc","rft","lft","abg"].forEach(function(k){if(!Object.keys(v[k]).length)delete v[k]});
  return{values:v,other:other};
}

function X4Spec(spec,title,rows){
  var s=String(spec||"").trim();
  if(!s){var m=/[–-]\s*([^–-]+)$/.exec(String(title||""));if(m&&!/^(report|profile|panel)$/i.test(m[1].trim()))s=m[1].trim()}
  if(!s&&(rows||[]).some(function(r){return/\bCSF\b/i.test(String(r.test||""))}))s="CSF";
  if(!s)return"";
  if(/^(csf|cerebro\s*spinal)/i.test(s))return"CSF";
  if(/^(whole\s*)?(edta\s*)?blood$/i.test(s))return"Blood";
  if(/^[A-Z]{2,4}$/.test(s))return s;
  s=s.toLowerCase();return s.charAt(0).toUpperCase()+s.slice(1);
}
function X4Mtb(rows,title,spec,panel){
  var mt=rows.filter(function(r){return/^MTB\s+detection/i.test(String(r.test||"").trim())})[0];
  if(!mt)return"";
  var sp=spec&&spec!=="Blood"?(spec==="CSF"?"CSF":spec.toLowerCase()):"",v=String(mt.result||"").replace(/\s+/g," ").trim().replace(/^MTB\b/i,"MTB").replace(/\s+(NOT DETECTED|DETECTED)$/i,function(m){return m.toLowerCase()});
  if(v===v.toUpperCase())v=v.replace(/^MTB\s*/,"MTB ").replace(/(not detected|detected)$/i,function(m){return m.toLowerCase()});
  var ex=rows.filter(function(r){return r!==mt&&!/^[-–—.\s]*$/.test(String(r.result||""))&&/resist/i.test(r.test)}).map(function(r){var n=String(r.test||"").replace(/\s+/g," ").trim().toLowerCase();return n.charAt(0).toUpperCase()+n.slice(1)+": "+String(r.result).toLowerCase()});
  return"GeneXpert MTB"+(sp?" ("+sp+")":"")+": "+v+(ex.length?" • "+ex.join("; "):"");
}
function X4VirusRows(rows,title,spec,panel){
  var QV=/^(not\s*detected|detected|negative|positive|reactive|non[- ]?reactive|absent|present|not\s*isolated|sample\s+insufficient)\b/i,DASH=/^[-–—.\s]*$/,AS=/PCR|ELISA|\bIg[MG]\b|NS1|antigen|antibod|virus|viral|smear|immunochromatography|\bICT\b|QBC|parasit|HBsAg|\bHCV\b|eCLIA|ELFA/i;
  var nb=rows.filter(function(r){var t=String(r.test||"").trim();return t&&!/^(virology\b.*|.*\b(syndrome|illness|panel))$/i.test(t)});
  var pr=nb.filter(function(r){var v=String(r.result||"").trim();return AS.test(r.test)&&(DASH.test(v)||QV.test(v))});
  if(pr.length<2||pr.length<nb.length*0.7)return"";
  var allPcr=pr.every(function(r){return/PCR/i.test(r.test)});
  var ab=function(t,v){var a=/^negative for\s+(.+)$/i.exec(String(v||"").trim()),r=a?a[1]:String(t||"").replace(/^Peripheral Smear$/i,"peripheral smear").replace(/^Anti-?IgG HCV$/i,"anti-HCV IgG").replace(/^Immunochromatography\s*\((\w+)\)$/i,"$1"),pc=!a&&/\bPCR\b/i.test(r);
    r=r.replace(/\s*real[- ]?time\s*PCR\b.*$/i,"").replace(/\s*\bPCR\s*$/i,"").replace(/\s+by\s+(?:ELISA|eCLIA|ELFA)\b.*$/i,"").replace(/\s+/g," ").trim().replace(/^Anti-?IgG HCV$/i,"anti-HCV IgG").replace(/^Human Coronaviruses?\s*-?\s*/i,"HCoV-").replace(/^Human Metapneumovirus$/i,"hMPV").replace(/^Respiratory Syncytial virus$/i,"RSV").replace(/^Cytomegalovirus$/i,"CMV").replace(/^Herpes Simplex Virus$/i,"HSV").replace(/^Varicella Zoster Virus$/i,"VZV").replace(/^SARS-?CoV-?2$/i,"SARS-CoV-2").replace(/229e$/i,"229E");
    return pc&&!allPcr?r+" PCR":r};
  var pos=[],neg=[],ins=[];
  pr.forEach(function(r){
    var t=String(r.test||"").trim(),v=String(r.result||"").trim();
    if(DASH.test(v))return;
    var nm=ab(t,v);
    if(/^sample\s+insufficient/i.test(v)){ins.push(nm);return}
    if(/not\s*detected|negative|non[- ]?reactive|absent|not\s*isolated/i.test(v))neg.push(nm);
    else if(/^(detected|positive|reactive|present)$/i.test(v))pos.push(nm);
    else pos.push(nm+" ("+(v===v.toUpperCase()?v.toLowerCase():v)+")");
  });
  if(!pos.length&&!neg.length&&!ins.length)return"";
  var sp=spec&&!/^(blood|edta\b.*)$/i.test(spec)?(spec==="CSF"?"CSF":spec.toLowerCase()):"";
  var all=String(panel||"")+" "+String(title||"")+" "+pr.map(function(r){return r.test}).join(" ");
  var hd;
  if(/respirat/i.test(all))hd="Respiratory viral panel (PCR"+(sp?", "+sp:"")+")";
  else{var pn=String(panel||"").replace(/^Virology\s+/i,"").replace(/\s*:?\s*Report$/i,"").trim();
    if(!pn&&/malaria|smear|\bICT\b|QBC/i.test(all))pn="Malaria";if(/HBsAg|\bHCV\b/i.test(all))pn="Hepatitis B/C screening";if(!pn)pn=allPcr?"Viral PCR":pr.some(function(r){return/PCR/i.test(r.test)})?"Serology / PCR":"Serology";
    if(panel)pn=pn.charAt(0).toUpperCase()+pn.slice(1).toLowerCase();if(!/panel$|^malaria$|screening$/i.test(pn))pn+=" panel";
    hd=pn+(sp?" ("+sp+")":"")}
  var out=pos.length?[hd+": "+pos.join(", ")+" detected"]:neg.length||!ins.length?[hd+": all negative"+(neg.length?": "+neg.join(", "):"")]:[hd];
  if(pos.length&&neg.length)out.push("Not detected: "+neg.join(", "));
  if(ins.length)out.push("Sample insufficient, repeat: "+ins.join(", "));
  return out.join(" • ");
}

function X4MtbText(txt,l){
  var t=String(txt||""),m=/MTB\s+detection\s+(?:MTB\s+)?(not\s+detected|detected)/i.exec(t);if(!m)return"";
  var sp=l?(/^(csf|cerebro)/i.test(l)?"CSF":String(l).toLowerCase()):"",ex=[],re=/([A-Za-z]+)\s+RESI?S?TANCE\s+(detected|not detected|indeterminate)/gi,q;
  while((q=re.exec(t)))if(!/^not/i.test(q[2]))ex.push(q[1].charAt(0).toUpperCase()+q[1].slice(1).toLowerCase()+" resistance: "+q[2].toLowerCase());
  return"GeneXpert MTB"+(sp?" ("+sp+")":"")+": MTB "+m[1].toLowerCase()+(ex.length?" \u2022 "+ex.join("; "):"");
}
function X4HivText(txt){
  var m=/HIV\s*1\/2\s*Test\s+((?:Negative|Positive|Reactive|Non[- ]?reactive)[^;]*)/i.exec(String(txt||""));if(!m)return"";
  var r=m[1].replace(/\s+/g," ").trim().replace(/\bby Rapid$/i,"by Rapid Test");return"HIV 1/2 Test \u2013 "+r;
}
window.PicuMap={X3InvValues:X3InvValues};})();
