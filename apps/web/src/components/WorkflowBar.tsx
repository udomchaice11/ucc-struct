import { Check, ChevronRight, CircleAlert } from 'lucide-react';

export type WorkflowStep = {
  label: string;
  status?: 'ready' | 'attention';
  onClick: () => void;
  disabled?: boolean;
};

export default function WorkflowBar({ steps }: { steps: WorkflowStep[] }) {
  return <nav className="workflow-bar" aria-label="ขั้นตอนงานโครงสร้าง">
    {steps.map((step, index) => <div key={step.label} className="workflow-item">
      {index > 0 && <ChevronRight size={13} aria-hidden="true" />}
      <button className="tb" type="button" disabled={step.disabled} data-status={step.status}
        title={step.status === 'ready' ? 'พร้อมสำหรับโมเดลปัจจุบัน' : step.status === 'attention' ? 'ต้องตรวจสำหรับโมเดลปัจจุบัน' : undefined}
        aria-label={`ขั้น ${step.label}${step.status === 'ready' ? ' · พร้อม' : step.status === 'attention' ? ' · ต้องตรวจ' : ''}`} onClick={step.onClick}>
        {step.status === 'ready' && <Check size={13} aria-hidden="true" />}
        {step.status === 'attention' && <CircleAlert size={13} aria-hidden="true" />}
        {step.label}
      </button>
    </div>)}
  </nav>;
}
