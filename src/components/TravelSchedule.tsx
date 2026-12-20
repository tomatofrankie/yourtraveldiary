import { useState, useEffect, useRef } from 'react';
import { Plus, Edit2, Trash2, MapPin, X, ChevronDown, ChevronRight } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { Trip, ScheduleItem } from '../types';
import { scheduleStorage, generateId } from '../utils/storage';
import { getCategoryColor } from '../utils/colors';
import { useCalendarNavigation } from '../utils/calendarNavigation';
import { CalendarPicker } from './CalendarPicker';
import { useTranslation } from '../utils/i18n';
import { resolveMapsLinkEdit, normalizeMapsLinkInput } from '../utils/mapsLink';

interface TravelScheduleProps {
  currentTrip: Trip | null;
}

const CATEGORIES = ['food', 'shopping', 'hotel', 'transportation', 'attraction', 'other'] as const;

export function TravelSchedule({ currentTrip }: TravelScheduleProps) {
  const { t } = useTranslation();
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [expandedDates, setExpandedDates] = useState<Record<string, boolean>>({});
  const [formData, setFormData] = useState<Partial<ScheduleItem>>({
    date: '',
    timeFrom: '',
    timeTo: '',
    location: '',
    category: 'attraction',
    googleMapsLink: '',
    notes: '',
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState<{ year: number; month: number }>({ year: new Date().getFullYear(), month: new Date().getMonth() });
  const { goToPreviousMonth, goToNextMonth, showLeftArrow, showRightArrow, dragOffset, dragDirection, isSnappingBack, calendarNavigationProps } = useCalendarNavigation(setCalendarMonth);

  const hasAutoExpandedRef = useRef<string>('');

  // Handle ESC key to close modals without saving
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showForm) {
          setShowForm(false);
          resetForm();
        }
        if (datePickerOpen) {
          setDatePickerOpen(false);
          setCalendarMonth({ year: new Date().getFullYear(), month: new Date().getMonth() });
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showForm, datePickerOpen]);

  const loadSchedules = () => {
    if (currentTrip) {
      const items = scheduleStorage.getAll(currentTrip.id);
      const sorted = items.sort((a, b) => {
        const dateCompare = a.date.localeCompare(b.date);
        return dateCompare !== 0 ? dateCompare : a.timeFrom.localeCompare(b.timeFrom);
      });
      setSchedules(sorted);

              // Auto-expand today's date if there are schedules for today
      // Only do this once per trip load
      const tripKey = currentTrip.id;
      if (hasAutoExpandedRef.current !== tripKey) {
        hasAutoExpandedRef.current = tripKey;
        const today = new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in local time
        const todaySchedules = items.filter(s => s.date === today);
        if (todaySchedules.length > 0) {
          setExpandedDates(prev => ({ ...prev, [today]: true }));
        }
      }
    }
  };

  useEffect(() => {
    if (currentTrip) {
      loadSchedules();
    }
  }, [currentTrip]);

  const getDaysInMonth = (year: number, month: number) => {
    return new Date(year, month + 1, 0).getDate();
  };

  const isDateInRange = (year: number, month: number, day: number, startDate: string, endDate: string): boolean => {
    if (!startDate || !endDate) return true;
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return dateStr >= startDate && dateStr <= endDate;
  };

  const getCalendarDays = () => {
    const firstDay = new Date(calendarMonth.year, calendarMonth.month, 1).getDay();
    const daysInMonth = getDaysInMonth(calendarMonth.year, calendarMonth.month);
    
    const days = [];
    for (let i = 0; i < firstDay; i++) {
      days.push(null);
    }
    for (let i = 1; i <= daysInMonth; i++) {
      days.push(i);
    }
    return days;
  };

  const openDatePicker = () => {
    // Navigate to the date's month if one is selected
    if (formData.date) {
      const date = parseISO(formData.date);
      setCalendarMonth({ year: date.getFullYear(), month: date.getMonth() });
    } else if (currentTrip?.startDate) {
      // Navigate to trip start date if no date is selected
      const date = parseISO(currentTrip.startDate);
      setCalendarMonth({ year: date.getFullYear(), month: date.getMonth() });
    }
    setDatePickerOpen(true);
  };

  const handleDateSelect = (selectedDate: string) => {
    setFormData({ ...formData, date: selectedDate });
    setDatePickerOpen(false);
    setCalendarMonth({ year: new Date().getFullYear(), month: new Date().getMonth() });
  };

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!currentTrip) return;

    // Validate mandatory fields and tell the user exactly what is
    // missing (the date is a picker button, so native `required`
    // cannot cover it).
    const missing: string[] = [];
    if (!formData.date) missing.push(t('Date'));
    if (!formData.timeFrom) missing.push(t('Start Time'));
    if (!formData.location?.trim()) missing.push(t('Details'));
    if (missing.length > 0) {
      setFormError(`${t('Please fill in the required fields')}: ${missing.join(', ')}`);
      return;
    }
    if (formData.timeTo && formData.timeTo < formData.timeFrom!) {
      setFormError(t('End time must be after or equal to start time'));
      return;
    }
    if (formData.googleMapsLink?.trim()) {
      try {
        new URL(normalizeMapsLinkInput(formData.googleMapsLink));
      } catch {
        setFormError(`${t('Google Maps Link')}: ${t('Please enter a valid URL')}`);
        return;
      }
    }
    setFormError(null);

    // Preserve fields the form does not edit (cached map coordinates,
    // link provenance) instead of wiping them on every edit.
    const existing = editingId ? schedules.find(s => s.id === editingId) : undefined;
    const item: ScheduleItem = {
      ...existing,
      id: editingId || generateId(),
      tripId: currentTrip.id,
      date: formData.date!,
      timeFrom: formData.timeFrom!,
      timeTo: formData.timeTo || "",
      location: formData.location!.trim(),
      category: formData.category as ScheduleItem['category'],
      // Clearing a link records an opt-out so the Map does not re-add
      // an auto link; a hand-pasted link clears the auto flag.
      ...resolveMapsLinkEdit(existing, formData.googleMapsLink, formData.location!.trim()),
      notes: formData.notes,
    };

    scheduleStorage.save(item, { explicitLinkEdit: true });
    loadSchedules();
    resetForm();
  };

  const handleEdit = (item: ScheduleItem) => {
    setFormData(item);
    setEditingId(item.id);
    setFormError(null);
    setShowForm(true);
  };

  const handleDelete = (id: string) => {
    if (confirm('Delete this schedule item?')) {
      scheduleStorage.delete(id);
      loadSchedules();
    }
  };

  const resetForm = () => {
    setFormData({
      date: '',
      timeFrom: '',
      timeTo: '',
      location: '',
      category: 'attraction',
      googleMapsLink: '',
      notes: '',
    });
    setEditingId(null);
    setFormError(null);
    setShowForm(false);
  };

  if (!currentTrip) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center">
          <MapPin className="w-16 h-16 mx-auto text-gray-400 dark:text-[#7e8fb8] mb-4" />
          <h2 className="text-xl font-semibold text-gray-700 dark:text-[#d3dbf0] mb-2">{t('No Trip Selected')}</h2>
          <p className="text-gray-500 dark:text-[#97a6c9]">{t('Create a new trip to add schedules')}</p>
        </div>
      </div>
    );
  }

  const groupedSchedules = schedules.reduce((acc, schedule) => {
    if (!acc[schedule.date]) {
      acc[schedule.date] = [];
    }
    acc[schedule.date].push(schedule);
    return acc;
  }, {} as Record<string, ScheduleItem[]>);

  return (
    <div className="space-y-6 max-w-full overflow-x-hidden">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h2 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-[#eef2ff]">{t('Travel Schedule')}</h2>
        <button
          onClick={() => setShowForm(true)}
          className="flex items-center gap-2 px-4 py-2 bg-purple-400 text-white rounded-lg hover:bg-purple-500 transition-colors"
        >
          <Plus className="w-5 h-5" />
          <span className="hidden sm:inline">{t('Add Schedule')}</span>
          <span className="sm:hidden">{t('Add')}</span>
        </button>
      </div>

      {/* Form Modal */}
      {showForm && (
        <div className="fixed inset-0 bg-gray-400/30 dark:bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => { setShowForm(false); resetForm(); }}>
          <div className="bg-white dark:bg-[#1a2748] rounded-lg shadow-xl max-w-md w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-[#2f4069]">
              <h3 className="text-lg font-semibold">
                {editingId ? t('Edit Schedule') : t('Add Schedule')}
              </h3>
              <button onClick={resetForm} className="text-gray-400 dark:text-[#7e8fb8] hover:text-gray-600 dark:hover:text-[#b4c0de]">
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <form onSubmit={handleSubmit} noValidate className="p-4 space-y-4">
              {formError && (
                <div role="alert" className="rounded-lg border border-red-200 dark:border-red-400/40 bg-red-50 dark:bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
                  {formError}
                </div>
              )}
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-[#d3dbf0] mb-1">{t('Date')}</label>
                <button
                  type="button"
                  onClick={openDatePicker}
                  className={`w-full px-3 py-2 border border-gray-300 dark:border-[#3a4f7d] rounded-lg text-left transition-colors hover:bg-gray-50 dark:hover:bg-[#0e1730] focus:ring-2 focus:ring-purple-400 focus:border-transparent ${formData.date ? 'text-gray-900 dark:text-[#eef2ff] font-medium' : 'text-gray-400 dark:text-[#7e8fb8]'}`}
                >
                  {formData.date ? format(parseISO(formData.date), 'MMM dd, yyyy') : 'Select date...'}
                </button>
              </div>

              {/* Stack on narrow phones: time inputs have a large intrinsic
                  min-width and overflow a 2-column grid. */}
              <div className="grid grid-cols-1 min-[480px]:grid-cols-2 gap-3">
                <div className="min-w-0">
                  <label className="block text-sm font-medium text-gray-700 dark:text-[#d3dbf0] mb-1">{t('From Time *')}</label>
                  <input
                    type="time"
                    required
                    value={formData.timeFrom}
                    onChange={(e) => setFormData({ ...formData, timeFrom: e.target.value })}
                    className={`w-full min-w-0 max-w-full px-3 py-2 border border-gray-300 dark:border-[#3a4f7d] rounded-lg focus:ring-2 focus:ring-purple-400 focus:border-transparent ${formData.timeFrom ? 'text-gray-900 dark:text-[#eef2ff]' : 'text-gray-300 dark:text-[#64769f]'}`}
                  />
                </div>
                <div className="min-w-0">
                  <label className="block text-sm font-medium text-gray-700 dark:text-[#d3dbf0] mb-1">{t('To Time')}</label>
                  <input
                    type="time"
                    value={formData.timeTo || ''}
                    onChange={(e) => setFormData({ ...formData, timeTo: e.target.value })}
                    className={`w-full min-w-0 max-w-full px-3 py-2 border border-gray-300 dark:border-[#3a4f7d] rounded-lg focus:ring-2 focus:ring-purple-400 focus:border-transparent ${formData.timeTo ? 'text-gray-900 dark:text-[#eef2ff]' : 'text-gray-300 dark:text-[#64769f]'}`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-[#d3dbf0] mb-1">{t('Details')}</label>
                <input
                  type="text"
                  required
                  value={formData.location}
                  onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-[#3a4f7d] rounded-lg focus:ring-2 focus:ring-purple-400 focus:border-transparent"
                  placeholder="Details"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-[#d3dbf0] mb-1">{t('Category')}</label>
                <select
                  value={formData.category}
                  onChange={(e) => setFormData({ ...formData, category: e.target.value as ScheduleItem['category'] })}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-[#3a4f7d] rounded-lg focus:ring-2 focus:ring-purple-400 focus:border-transparent"
                >
                  {CATEGORIES.map(cat => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-[#d3dbf0] mb-1">{t('Google Maps Link')}</label>
                <input
                  type="url"
                  value={formData.googleMapsLink || ''}
                  onChange={(e) => setFormData({ ...formData, googleMapsLink: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-[#3a4f7d] rounded-lg focus:ring-2 focus:ring-purple-400 focus:border-transparent"
                  placeholder="https://maps.google.com/..."
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-[#d3dbf0] mb-1">{t('Notes')}</label>
                <textarea
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  rows={3}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-[#3a4f7d] rounded-lg focus:ring-2 focus:ring-purple-400 focus:border-transparent"
                  placeholder={t('Additional notes...')}
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="submit"
                  className="flex-1 px-4 py-2 bg-purple-400 text-white rounded-lg hover:bg-purple-500 transition-colors"
                >
                  {editingId ? t('Update') : t('Add')}
                </button>
                <button
                  type="button"
                  onClick={resetForm}
                  className="px-4 py-2 bg-gray-200 dark:bg-[#2a3a66] text-gray-700 dark:text-[#d3dbf0] rounded-lg hover:bg-gray-300 dark:hover:bg-[#35497c] transition-colors"
                >
                  {t('Cancel')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Date Picker Modal */}
      {datePickerOpen && (
        <div className="fixed inset-0 bg-gray-400/30 dark:bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => { setDatePickerOpen(false); setCalendarMonth({ year: new Date().getFullYear(), month: new Date().getMonth() }); }}>
          <div className="bg-white dark:bg-[#1a2748] rounded-lg shadow-xl p-6 max-w-sm w-full" onClick={(e) => e.stopPropagation()}>
            <CalendarPicker
              calendarMonth={calendarMonth}
              selectedDate={formData.date || undefined}
              minDate={currentTrip?.startDate}
              maxDate={currentTrip?.endDate}
              dragOffset={dragOffset}
              dragDirection={dragDirection}
              isSnappingBack={isSnappingBack}
              showLeftArrow={showLeftArrow}
              showRightArrow={showRightArrow}
              onPreviousMonth={goToPreviousMonth}
              onNextMonth={goToNextMonth}
              onSelectDate={handleDateSelect}
              calendarNavigationProps={calendarNavigationProps}
              header={<div className="mb-4"><h3 className="text-lg font-semibold text-gray-900 dark:text-[#eef2ff]">{t('Select Date')}</h3></div>}
              footer={
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => { setDatePickerOpen(false); setCalendarMonth({ year: new Date().getFullYear(), month: new Date().getMonth() }); }}
                    className="flex-1 px-4 py-2 bg-gray-200 dark:bg-[#2a3a66] text-gray-700 dark:text-[#d3dbf0] rounded-lg hover:bg-gray-300 dark:hover:bg-[#35497c] transition-colors"
                  >
                    {t('Close')}
                  </button>
                </div>
              }
            />
          </div>
        </div>
      )}

      {/* Schedule List */}
      <div className="space-y-6">
        {Object.entries(groupedSchedules).length === 0 ? (
          <div className="text-center py-12 bg-white dark:bg-[#1a2748] rounded-lg border border-gray-200 dark:border-[#2f4069]">
            <p className="text-gray-500 dark:text-[#97a6c9]">{t('No schedules added yet')}</p>
          </div>
        ) : (
          Object.entries(groupedSchedules)
            .sort(([dateA], [dateB]) => dateA.localeCompare(dateB))
            .map(([date, items]) => {
              const isExpanded = expandedDates[date] || false;
              return (
                <div key={date} className="bg-white dark:bg-[#1a2748] rounded-lg shadow-sm border border-gray-200 dark:border-[#2f4069] overflow-hidden">
                  <button 
                    onClick={() => setExpandedDates(prev => ({ ...prev, [date]: !prev[date] }))}
                    className="w-full text-left bg-purple-50 dark:bg-[#241d4d] hover:bg-purple-100 dark:hover:bg-[#2e2560] px-4 py-3 border-b border-purple-100 dark:border-purple-400/25 transition-colors flex items-center justify-between"
                  >
                    <h3 className="font-semibold text-gray-900 dark:text-[#eef2ff]">
                      {format(parseISO(date), 'EEEE, MMMM dd, yyyy')}
                    </h3>
                    <div className="text-purple-400">
                      {isExpanded ? <ChevronDown className="w-5 h-5" /> : <ChevronRight className="w-5 h-5" />}
                    </div>
                  </button>
                  {isExpanded && (
                    <div className="divide-y divide-gray-100 dark:divide-[#26355c]">
                      {items.map(item => (
                        <div key={item.id} className="p-4 hover:bg-gray-50 dark:hover:bg-[#0e1730] transition-colors">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex gap-2 sm:gap-4 flex-1 min-w-0">
                              <div className="flex-shrink-0 w-20 sm:w-24 text-xs sm:text-sm font-medium text-gray-600 dark:text-[#b4c0de]">
                                {item.timeFrom}
                                {item.timeTo && <span className="block text-gray-400 dark:text-[#7e8fb8]">→ {item.timeTo}</span>}
                              </div>
                              <div className="flex-1 min-w-0">
                                <h4 className="font-medium text-gray-900 dark:text-[#eef2ff] truncate">{item.location}</h4>
                                <span className={`inline-block mt-1 px-2 py-1 text-xs rounded-full border ${getCategoryColor(item.category)}`}>
                                  {item.category.charAt(0).toUpperCase() + item.category.slice(1)}
                                </span>
                                {item.notes && (
                                  <p className="text-sm text-gray-600 dark:text-[#b4c0de] mt-2 break-words">{item.notes}</p>
                                )}
                                {item.googleMapsLink && (
                                  <a
                                    href={item.googleMapsLink}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-xs text-purple-600 dark:text-purple-300 hover:underline mt-1 inline-block"
                                  >
                                    {t('View on Google Maps →')}
                                  </a>
                                )}
                              </div>
                            </div>
                            <div className="flex gap-1 flex-shrink-0">
                              <button
                                onClick={() => handleEdit(item)}
                                className="p-1 text-gray-400 dark:text-[#7e8fb8] hover:text-purple-600 dark:hover:text-purple-300 transition-colors"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => handleDelete(item.id)}
                                className="p-1 text-gray-400 dark:text-[#7e8fb8] hover:text-red-600 dark:hover:text-red-300 transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
        )}
      </div>
    </div>
  );
}
