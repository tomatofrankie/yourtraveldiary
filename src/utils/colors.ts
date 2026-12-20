export const categoryColors: Record<string, string> = {
  // Schedule Categories
  food: 'bg-orange-100 dark:bg-orange-500/20 text-orange-800 dark:text-orange-200 border-orange-200 dark:border-orange-400/40',
  shopping: 'bg-pink-100 dark:bg-pink-500/20 text-pink-800 dark:text-pink-200 border-pink-200 dark:border-pink-400/40',
  hotel: 'bg-blue-100 dark:bg-blue-500/20 text-blue-800 dark:text-blue-200 border-blue-200 dark:border-blue-400/40',
  transportation: 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-400/40',
  attraction: 'bg-fuchsia-100 dark:bg-fuchsia-500/20 text-fuchsia-800 dark:text-fuchsia-200 border-fuchsia-200 dark:border-fuchsia-400/40',
  other: 'bg-gray-100 dark:bg-[#22315a] text-gray-800 dark:text-[#e6ebfb] border-gray-200 dark:border-[#2f4069]',
  
  // Expenses Categories
  accommodation: 'bg-blue-100 dark:bg-blue-500/20 text-blue-800 dark:text-blue-200 border-blue-200 dark:border-blue-400/40',
  transport: 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-400/40',
  entertainment: 'bg-purple-100 dark:bg-[#2e2560] text-purple-800 dark:text-purple-200 border-purple-200 dark:border-purple-400/35',
  others: 'bg-gray-100 dark:bg-[#22315a] text-gray-800 dark:text-[#e6ebfb] border-gray-200 dark:border-[#2f4069]',

  // Shopping Categories
  clothes: 'bg-rose-100 dark:bg-rose-500/20 text-rose-800 dark:text-rose-200 border-rose-200 dark:border-rose-400/40',
  electronics: 'bg-cyan-100 dark:bg-cyan-500/20 text-cyan-800 dark:text-cyan-200 border-cyan-200 dark:border-cyan-400/40',
  souvenirs: 'bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-400/40',

  // Travel Info Categories
  flight: 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-400/40',
  'car rental': 'bg-teal-100 dark:bg-teal-500/20 text-teal-800 dark:text-teal-200 border-teal-200 dark:border-teal-400/40',
  restaurant: 'bg-orange-100 dark:bg-orange-500/20 text-orange-800 dark:text-orange-200 border-orange-200 dark:border-orange-400/40',
};

export function getCategoryColor(category: string): string {
  const normalized = category.toLowerCase();
  return categoryColors[normalized] || 'bg-purple-100 dark:bg-[#2e2560] text-purple-800 dark:text-purple-200 border-purple-200 dark:border-purple-400/35';
}
