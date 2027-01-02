import React, { useRef } from 'react';
import { Calendar } from 'lucide-react';

/**
 * แปลงวันที่รูปแบบ ISO (YYYY-MM-DD) เป็น วัน/เดือน/ปี (DD/MM/YYYY)
 */
export function formatDateDMY(isoDate) {
  const match = String(isoDate || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return '';
  return `${match[3]}/${match[2]}/${match[1]}`;
}

/**
 * ช่องเลือกวันที่ที่บังคับแสดงผลเป็น วัน/เดือน/ปี (DD/MM/YYYY) เสมอ
 * โดยไม่ต้องพึ่งภาษาของ Browser / OS และยังคงส่งค่า value/onChange เป็น YYYY-MM-DD เหมือนเดิม
 */
export default function DateInput({
  value = '',
  onChange,
  required = false,
  disabled = false,
  min,
  max,
  placeholder = 'วว/ดด/ปปปป',
  className = '',
  iconClassName = 'w-4 h-4 text-slate-400',
  iconPositionClassName = 'left-3',
  ariaLabel,
}) {
  const inputRef = useRef(null);
  const displayText = formatDateDMY(value);

  const handleOpenPicker = () => {
    if (disabled) return;
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    if (typeof el.showPicker === 'function') {
      try {
        el.showPicker();
      } catch {
        // กรณี Browser ไม่อนุญาต showPicker() จะทำงานผ่านการคลิก <input type="date"> ที่ซ้อนอยู่แทน
      }
    }
  };

  return (
    <div
      className={`relative flex items-center select-none ${
        disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
      }`}
      onClick={handleOpenPicker}
    >
      <Calendar
        className={`${iconClassName} absolute ${iconPositionClassName} top-1/2 -translate-y-1/2 pointer-events-none z-10`}
      />

      {/* ข้อความแสดงผลแบบ วัน/เดือน/ปี (DD/MM/YYYY) */}
      <div
        className={`w-full pointer-events-none truncate ${className} ${
          displayText ? '' : 'text-slate-400'
        }`}
      >
        {displayText || placeholder}
      </div>

      {/* native input type="date" แบบโปร่งใสซ้อนอยู่เพื่อให้คลิกเลือกปฏิทินได้บนทุกอุปกรณ์ */}
      <input
        ref={inputRef}
        type="date"
        value={value}
        onChange={onChange}
        required={required}
        disabled={disabled}
        min={min}
        max={max}
        aria-label={ariaLabel}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed z-20"
      />
    </div>
  );
}
