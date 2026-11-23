import {money,prorate,mutate,active,uid,today,assert} from '../my-tech-accounting/model.mjs';
import {signatureHtml} from './signature.mjs';
import {wageCalculation,validateWage,wageLabel,payrollPayments,payrollPaidAmount,payrollPaymentLabel} from '../my-tech-accounting/wages.mjs';

const text=(v,max=200)=>{assert(typeof v==='string'&&v.trim()&&v.length<=max,'กรอกข้อความให้ครบและไม่เกิน '+max+' ตัวอักษร');return v.trim();};
const amount=v=>money(v??'0');
const items=rows=>{assert(Array.isArray(rows)&&rows.length<=40,'เพิ่มรายการได้ไม่เกิน 40 รายการต่อประเภท');return rows.map(x=>({label:text(x.label,100),amount:amount(x.amount)}));};
export const payrollInitial=s=>({...s,employees:s.employees||[],payroll:s.payroll||[]});
export const paymentActive=(s,p)=>payrollPaidAmount(active(s),p)>0;
export function validatePayroll(s){
  for(const e of s.employees||[])assert(typeof e.code==='string'&&e.code&&typeof e.name==='string'&&e.name&&typeof e.active==='boolean'&&Number.isSafeInteger(e.baseSalary)&&e.baseSalary>=0,'ข้อมูลพนักงานไม่ถูกต้อง');
  const unique=new Set(), activeEntries=active(s);
  for(const p of s.payroll||[]){
    assert(s.employees.some(e=>e.id===p.employeeId)&&/^\d{4}-(0[1-9]|1[0-2])$/.test(p.month)&&p.employee&&typeof p.employee.name==='string'&&typeof p.employee.code==='string','ข้อมูลพนักงานหรือเดือนในเงินเดือนไม่ถูกต้อง');
    assert(['draft','paid','cancelled'].includes(p.status)&&Number.isSafeInteger(p.baseSalary)&&p.baseSalary>=0,'สถานะหรือฐานเงินเดือนไม่ถูกต้อง');
    for(const xs of [p.earnings,p.deductions])assert(Array.isArray(xs)&&xs.length<=40&&xs.every(x=>typeof x.label==='string'&&x.label.trim()&&Number.isSafeInteger(x.amount)&&x.amount>=0),'รายการเพิ่มหรือหักไม่ถูกต้อง');
    validateWage(p.wage);const gross=p.baseSalary+(p.wage?.amount||0)+p.earnings.reduce((a,x)=>a+x.amount,0),deductions=p.deductions.reduce((a,x)=>a+x.amount,0);
    assert(Number.isSafeInteger(gross)&&gross<=1e12&&p.gross===gross&&p.totalDeductions===deductions&&p.net===gross-deductions&&p.net>=0,'ยอดเงินเดือนไม่ตรงกับรายละเอียด');
    if(p.status!=='cancelled'){const key=p.employeeId+':'+p.month;assert(!unique.has(key),'รายการเงินเดือนซ้ำในเดือนเดียวกัน');unique.add(key);}
    if(p.paymentEntryId){const entry=s.entries.find(e=>e.id===p.paymentEntryId);assert(entry&&entry.type==='expense'&&entry.payrollId===p.id&&entry.amount>0,'รายการจ่ายเงินเดือนไม่ตรงกับบัญชี');}
    const paid=payrollPaidAmount(activeEntries,p);
    assert(paid<=p.net&&(p.status!=='cancelled'||paid===0),'ยอดจ่ายเงินเดือนไม่ตรงกับบัญชี');
    if(p.status==='paid')assert(p.paymentEntryId,'เงินเดือนที่จ่ายแล้วไม่มีรายการจ่าย');
  }
}
export function payrollMutate(old,action,p,user){
  assert(user.role==='owner','เฉพาะเจ้าของจัดการเงินเดือนได้');
  let s=structuredClone(payrollInitial(old));
  const stamp={id:uid(),createdAt:new Date().toISOString(),by:user.name};
  let result;
  if(action==='employee'){
    const prev=p.id?s.employees.find(e=>e.id===p.id):null;
    assert(!p.id||prev,'ไม่พบพนักงาน');
    const code=text(p.code,40);assert(!s.employees.some(e=>e.code===code&&e.id!==prev?.id),'รหัสพนักงานซ้ำ');
    result={...(prev||stamp),code,name:text(p.name,120),position:String(p.position||'').slice(0,120),baseSalary:amount(p.baseSalary),bank:String(p.bank||'').slice(0,200),note:String(p.note||'').slice(0,500),active:p.active!==false&&p.active!=='false'};
    if(prev)s.employees[s.employees.indexOf(prev)]=result;else s.employees.push(result);
  }else if(action==='payrollSave'){
    const prev=p.id?s.payroll.find(x=>x.id===p.id):null;
    assert(!p.id||prev,'ไม่พบรายการเงินเดือน');assert(prev?.status!=='cancelled','เงินเดือนที่ยกเลิกแล้วแก้ไขไม่ได้');
    const paid=prev?payrollPaidAmount(active(s),prev):0;
    if(paid){assert(Number.isSafeInteger(p.expectedRevision),'โหลดค่าแรงล่าสุดก่อนแก้ไข');assert(p.employeeId===prev.employeeId&&p.month===prev.month,'เปลี่ยนพนักงานหรือเดือนของงวดที่มีรายการจ่ายไม่ได้');text(p.editReason,500);}
    if(prev&&p.expectedRevision!==undefined)assert(p.expectedRevision===(prev.revision||1),'ข้อมูลค่าแรงเปลี่ยนแล้ว กรุณาโหลดใหม่ก่อนบันทึก');
    const employee=s.employees.find(e=>e.id===p.employeeId);assert(employee&&(employee.active||prev?.employeeId===employee.id),'เลือกพนักงานที่ยังทำงาน');
    assert(/^\d{4}-(0[1-9]|1[0-2])$/.test(p.month),'เลือกเดือนเงินเดือน');
    assert(!s.payroll.some(x=>x.id!==prev?.id&&x.employeeId===employee.id&&x.month===p.month&&x.status!=='cancelled'),'มีเงินเดือนพนักงานคนนี้ในเดือนนี้แล้ว');
    const baseSalary=amount(p.baseSalary),earnings=items(p.earnings||[]),deductions=items(p.deductions||[]),wage=p.wage===undefined?prev?.wage||null:wageCalculation(p.wage);
    const gross=baseSalary+(wage?.amount||0)+earnings.reduce((a,x)=>a+x.amount,0),totalDeductions=deductions.reduce((a,x)=>a+x.amount,0),net=gross-totalDeductions;
    assert(Number.isSafeInteger(gross)&&gross<=1e12&&net>=0,'รายการหักต้องไม่เกินรายได้รวม');
    assert(net>=paid,'ยอดสุทธิใหม่ต้องไม่น้อยกว่ายอดจ่ายจริง');
    result={...(prev||stamp),company:structuredClone(prev?prev.company||{...s.company,signature:null}:s.company),employeeId:employee.id,employee:{code:employee.code,name:employee.name,position:employee.position,bank:employee.bank},month:p.month,baseSalary,wage,earnings,deductions,gross,totalDeductions,net,revision:prev?(prev.revision||1)+1:1,note:String(p.note||'').slice(0,500),status:paid&&net===paid?'paid':'draft',paymentEntryId:paid?prev.paymentEntryId:null,paidAt:paid?prev.paidAt:null,updatedAt:new Date().toISOString()};
    if(prev){s.audit.push({...stamp,id:uid(),action:'payrollAdjustment',recordId:prev.id,note:String(p.editReason||'ปรับฉบับร่าง').slice(0,500),beforePayroll:structuredClone(prev)});s.payroll[s.payroll.indexOf(prev)]=result;}else s.payroll.push(result);
  }else if(action==='payrollPay'){
    let slip=s.payroll.find(x=>x.id===p.id);assert(slip&&slip.status!=='cancelled','ไม่พบเงินเดือนที่จ่ายได้');const paid=payrollPaidAmount(active(s),slip);
    assert(!p.adjustment||!paid,'ต้องกลับรายการจ่ายก่อนปรับเงินเดือน');
    if(p.expectedRevision!==undefined)assert(p.expectedRevision===(slip.revision||1),'ข้อมูลค่าแรงเปลี่ยนแล้ว กรุณาโหลดใหม่ก่อนจ่าย');
    if(p.adjustment){assert(Number.isSafeInteger(p.expectedRevision),'โหลดค่าแรงล่าสุดก่อนปรับและจ่าย');const a=p.adjustment,baseSalary=amount(a.baseSalary),earnings=items(a.earnings),deductions=items(a.deductions),wage=a.wage===undefined?slip.wage||null:wageCalculation(a.wage),gross=baseSalary+(wage?.amount||0)+earnings.reduce((n,x)=>n+x.amount,0),totalDeductions=deductions.reduce((n,x)=>n+x.amount,0),net=gross-totalDeductions;assert(Number.isSafeInteger(gross)&&gross<=1e12&&net>=0,'รายการหักต้องไม่เกินรายได้รวม');const revised={baseSalary,earnings,deductions,wage,gross,totalDeductions,net,note:String(a.note??slip.note??'').slice(0,500)},changed=['baseSalary','earnings','deductions','wage','note'].some(k=>JSON.stringify(slip[k]??(k==='wage'?null:''))!==JSON.stringify(revised[k]));if(changed){s.audit.push({...stamp,id:uid(),action:'payrollAdjustment',recordId:slip.id,note:text(a.editReason,500),beforePayroll:structuredClone(slip)});Object.assign(slip,revised);}}
    const outstanding=slip.net-paid;
    const paymentAmount=p.amount===undefined?outstanding:money(p.amount);
    assert(paymentAmount>0&&paymentAmount<=outstanding,'ยอดจ่ายต้องมากกว่า 0 และไม่เกินยอดค้างจ่าย');
    const account=s.accounts.find(a=>a.id===p.accountId);assert(account?.scope==='business','เลือกบัญชีกิจการ');
    const payment=mutate(s,'entry',{type:'expense',accountId:account.id,amount:(paymentAmount/100).toFixed(2),date:p.date||today(),project:'เงินเดือน',note:'จ่ายเงินเดือนงวด '+slip.month},user);
    s=payment.state;result=s.payroll.find(x=>x.id===p.id);result.paymentEntryId=payment.result.id;result.status=paymentAmount===outstanding?'paid':'draft';result.paidAt=p.date||today();result.revision=(slip.revision||1)+1;result.updatedAt=stamp.createdAt;
    payment.result.payrollId=slip.id;
    s.entries.find(x=>x.id===payment.result.id).payrollId=slip.id;
  }else if(action==='payrollCancel'){
    result=s.payroll.find(x=>x.id===p.id);assert(result&&result.status!=='cancelled','ไม่พบรายการที่ยกเลิกได้');assert(!paymentActive(s,result),'ต้องกลับรายการจ่ายเงินก่อนยกเลิก');result.status='cancelled';result.cancelReason=text(p.note,500);
  }else throw new Error('ไม่รองรับคำสั่งเงินเดือน');
  s.revision++;s.audit.push({...stamp,action,recordId:result.id,note:action==='employee'?result.code:(result.month||'')});
  return {state:s,result};
}

export function payslipHtml(s,p){
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmt=n=>new Intl.NumberFormat('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2}).format(n/100);
  const rows=xs=>xs.map(x=>`<tr><td>${esc(x.label)}</td><td class="num">${fmt(x.amount)}</td></tr>`).join('');
  const company=p.company||{...s.company,signature:null};
  const payments=payrollPayments(active(s),p),paid=payments.reduce((total,entry)=>total+entry.amount,0),status=payrollPaymentLabel(p,paid);
  return `<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>สลิปเงินเดือน ${esc(p.month)}</title><link rel="stylesheet" href="/document.css"><body><div class="controls"><button id="print">พิมพ์ / บันทึก PDF</button><button id="png">ดาวน์โหลดภาพ PNG</button><span id="message"></span><a href="/">กลับหน้าระบบ</a></div><main id="document"><header><div><div class="brand">${esc(company.name)}</div><p>${esc(company.address)}</p></div><div><h1>สลิปเงินเดือน</h1><p>งวด ${esc(p.month)} · ${status}</p>${p.status==='cancelled'?'<b class="cancelled">ยกเลิก · '+esc(p.cancelReason)+'</b>':''}</div></header><section class="customer"><h2>${esc(p.employee.name)}</h2><p>รหัส ${esc(p.employee.code)} · ${esc(p.employee.position)}</p><p>บัญชีรับเงิน: ${esc(p.employee.bank)}</p></section><h2>รายได้</h2><table><tbody>${rows([{label:'เงินเดือนพื้นฐาน',amount:p.baseSalary},...(p.wage?[{label:wageLabel(p.wage),amount:p.wage.amount}]:[]),...p.earnings])}<tr><th>รวมรายได้</th><th class="num">${fmt(p.gross)}</th></tr></tbody></table><h2>รายการหัก</h2><table><tbody>${rows(p.deductions)}<tr><th>รวมหัก</th><th class="num">${fmt(p.totalDeductions)}</th></tr></tbody></table><section class="summary"><div>${esc(p.note)}</div><div class="totals"><p class="grand"><span>สุทธิ (บาท)</span><b>${fmt(p.net)}</b></p><p>จ่ายแล้ว ${fmt(paid)} บาท</p>${payments.map(entry=>`<p>${esc(entry.date)} · ${fmt(entry.amount)} บาท</p>`).join('')}<p>ค้างจ่าย ${fmt(p.status==='cancelled'?0:p.net-paid)} บาท</p></div></section><div class="signatures"><div>ผู้จัดทำ / ผู้อนุมัติ${signatureHtml(company)}</div><div>ผู้รับเงิน ____________________</div></div><footer>ยอดเพิ่มและหักตามที่ผู้จัดทำระบุ · ไม่มีการคำนวณภาษีหรือประกันสังคมอัตโนมัติ</footer></main><script src="/document.js"></script></body></html>`;
}
