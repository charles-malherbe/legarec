export { renderPage } from './page';
export { Charte, charteCss, type CharteAssets } from './pdf/Charte';
export { CaseStatement, type CaseStatementData } from './pdf/CaseStatement';
export { CreditorFile, type CreditorFileData } from './pdf/CreditorFile';
export { PaymentPlan, SignedPlan, type PaymentPlanData, type PlanSignatureFacts, type SignedPlanData } from './pdf/PaymentPlan';
export { Receipt, type ReceiptData } from './pdf/Receipt';
export { Report, type ReportData, type ReportPart } from './pdf/Report';
export { Rib, type RibData } from './pdf/Rib';
export { Statement, type RemittanceData, type StatementData } from './pdf/Statement';
export { firmIdentity, type FirmLine } from './pdf/parts';
export { BillingPage, type BillingBlocks, type BillingData, type BillingFamily, type BillingLine } from './pdf/BillingPage';
export {
  addressFits,
  Letter,
  letterTextSize,
  type ClaimInvoice,
  type LetterData,
  type LetterPlan,
  type LetterSpace,
  type LetterSettlement,
  type RecoveryData,
} from './pdf/Letter';
export { addressSize, ENVELOPE, RECIPIENT_BOX } from './pdf/window';
export { filledZones, renderBilling, renderRecovery, smsText, type BillingFacts, type RecoveryFacts, type Values } from './templates';
export { EMAIL_NAMES, isEmailName, plainTextOf, renderEmail, type EmailName, type RenderedEmail } from './emails/render';
