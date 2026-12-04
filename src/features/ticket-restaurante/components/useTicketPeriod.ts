import { useState } from 'react';
import { addMonths } from '../domain/ticketDates';

type TicketPeriod = { year: number; month: number };

export function useTicketPeriod(initial: TicketPeriod) {
  const [period, setPeriod] = useState(initial);

  const setYear = (value: string) => {
    const year = Number(value);
    if (Number.isInteger(year) && year >= 1900 && year <= 2200) {
      setPeriod((current) => ({ ...current, year }));
    }
  };

  const setMonth = (value: string) => {
    const month = Number(value);
    if (Number.isInteger(month) && month >= 1 && month <= 12) {
      setPeriod((current) => ({ ...current, month }));
    }
  };

  const moveMonth = (offset: number) => {
    setPeriod((current) => addMonths(current.year, current.month, offset));
  };

  return { period, setPeriod, setYear, setMonth, moveMonth };
}
