import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"

// Executa o modulo TypeScript como JavaScript: ele usa apenas sintaxe removivel
// pelo Node 22+ com --experimental-strip-types (script dedicado no package.json).
const cnab = await import("../supabase/functions/_shared/santander-cnab240.ts")
const financialProvider = await import("../supabase/functions/_shared/financial-provider.ts")

const profile={companyRegistrationType:"2",companyRegistration:"12345678000199",transmissionCode:"123456789012345",beneficiaryName:"ESCOLA TESTE",branchNumber:"1234",branchDigit:"5",accountNumber:"123456789",accountDigit:"0",collectionType:"5",registrationForm:"1",documentType:"2",documentSpecies:"04",interestCode:"2",monthlyInterestPercent:1,fineCode:"2",finePercent:2,protestCode:"0",protestDays:0,writeOffCode:"2",writeOffDays:0}
const charge={ourNumber:"1234567890123",documentNumber:"TESTE-0001",beneficiaryReference:"charge-sintetica-1",dueDate:"2026-11-10",issueDate:"2026-10-09",amountCents:98765,payerRegistrationType:"1",payerRegistration:"12345678901",payerName:"PAGADOR TESTE",payerAddress:"RUA DE TESTE 100",payerDistrict:"CENTRO",payerPostalCode:"01001000",payerCity:"SAO PAULO",payerState:"SP",finalBeneficiaryRegistrationType:"2",finalBeneficiaryRegistration:"12345678000199",finalBeneficiaryName:"ESCOLA TESTE"}

const file=cnab.buildSantanderRemittance(profile,[charge],1,"2026-10-09")
const validation=cnab.validateCnab240(file)
assert.equal(validation.recordCount,7)
assert.ok(validation.lines.every(line=>line.length===240))
assert.equal(validation.lines[2][13],"P")
assert.equal(validation.lines[3][13],"Q")
assert.equal(validation.lines[4][13],"R")
assert.equal(validation.lines[2].slice(117,141),"2"+"10112026"+"000000000100000")
assert.equal(validation.lines[2].slice(220,227),"0002000")
assert.equal(validation.lines[4].slice(65,89),"2"+"10112026"+"000000000000200")
assert.equal(Number(validation.lines.at(-1).slice(23,29)),7)
assert.throws(()=>cnab.buildSantanderRemittance({...profile,transmissionCode:""},[charge],1,"2026-10-09"),/transmissionCode/)
assert.throws(()=>cnab.validateCnab240(file.replace(/^.{10}/,"03300000")),/Linha 1 possui|Headers\/trailers/)

const lines=file.replace(/\r\n$/,"").split("\r\n")
lines[0]=lines[0].slice(0,142)+"2"+lines[0].slice(143)
lines[2]=lines[2].slice(0,13)+"T"+lines[2].slice(14,15)+"03"+lines[2].slice(17,40)+"1234567890123"+lines[2].slice(53,77)+"000000000098765"+lines[2].slice(92,100)+"charge-sintetica-1".padEnd(25)+lines[2].slice(125,208)+"0000000000"+lines[2].slice(218)
lines[3]=lines[3].slice(0,13)+"U"+lines[3].slice(14,15)+"06"+lines[3].slice(17,77)+"000000000098765"+"000000000098765"+lines[3].slice(107,137)+"09102026"+"10102026"+lines[3].slice(153)
const returnFile=lines.join("\r\n")+"\r\n"
const parsed=cnab.parseSantanderReturn(returnFile)
assert.equal(parsed.events.length,2)
assert.equal(parsed.events[0].ourNumber,"1234567890123")
assert.equal(parsed.events[1].paidAmountCents,98765)
assert.equal(parsed.events[1].occurrenceDate,"2026-10-09")
assert.equal(cnab.isDefinitiveSantanderSettlement("06",98765,98765),true)
assert.equal(cnab.isDefinitiveSantanderSettlement("17",100000,98765),true)
assert.equal(cnab.isDefinitiveSantanderSettlement("93",98765,98765),false)
assert.equal(cnab.isDefinitiveSantanderSettlement("06",98764,98765),false)
assert.equal(financialProvider.isDefinitiveSantanderPayment("LIQUIDADO",null),true)
assert.equal(financialProvider.isDefinitiveSantanderPayment("BAIXADO","Pagamento via PIX"),true)
assert.equal(financialProvider.isDefinitiveSantanderPayment("BAIXADO","Baixa automática"),false)
assert.equal(financialProvider.isDefinitiveSantanderPayment("ATIVO","Baixa operacional"),false)

const migration=await readFile(new URL("../supabase/migrations/20261009131704_santander_cnab240_batches.sql",import.meta.url),"utf8")
for(const table of ["financial_cnab_profiles","financial_cnab_batches","financial_cnab_batch_items","financial_cnab_files","financial_cnab_return_events"]) assert.match(migration,new RegExp(`alter table public\\.${table} enable row level security`,`i`))
assert.match(migration,/unique index financial_cnab_active_charge_idx/i)
assert.match(migration,/revoke all on private\.financial_cnab_file_contents/i)
assert.doesNotMatch(migration,/insert into public\.financial_cnab_profiles/i)
console.log("santander cnab240 contracts: ok")
