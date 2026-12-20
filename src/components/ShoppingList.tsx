import { useState, useEffect } from 'react';
import { Plus, Edit2, Trash2, ShoppingBag, X, Check, Link as LinkIcon } from 'lucide-react';
import { Trip, ShoppingItem } from '../types';
import { shoppingStorage, generateId } from '../utils/storage';
import { getCategoryColor } from '../utils/colors';
import { useTranslation } from '../utils/i18n';

interface ShoppingListProps {
  currentTrip: Trip | null;
}

export function ShoppingList({ currentTrip }: ShoppingListProps) {
  const { t } = useTranslation();
  const [items, setItems] = useState<ShoppingItem[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<Partial<ShoppingItem>>({
    name: '',
    category: '',
    link: '',
    purchased: false,
  });

  // Handle ESC key to close modals without saving
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showForm) {
          setShowForm(false);
          resetForm();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showForm]);

  useEffect(() => {
    if (currentTrip) {
      loadItems();
    }
  }, [currentTrip]);

  const loadItems = () => {
    if (currentTrip) {
      const data = shoppingStorage.getAll(currentTrip.id);
      setItems(data);
    }
  };

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!currentTrip) return;

    // Validate mandatory fields
    if (!formData.name || !formData.category) {
      return;
    }

    const item: ShoppingItem = {
      id: editingId || generateId(),
      tripId: currentTrip.id,
      name: formData.name,
      category: formData.category,
      link: formData.link || "",
      purchased: formData.purchased || false,
    };

    shoppingStorage.save(item);
    loadItems();
    resetForm();
  };

  const handleEdit = (item: ShoppingItem) => {
    setFormData(item);
    setEditingId(item.id);
    setShowForm(true);
  };

  const handleDelete = (id: string) => {
    if (confirm('Delete this item?')) {
      shoppingStorage.delete(id);
      loadItems();
    }
  };

  const togglePurchased = (item: ShoppingItem) => {
    const updated = { ...item, purchased: !item.purchased };
    shoppingStorage.save(updated);
    loadItems();
  };

  const resetForm = () => {
    setFormData({
      name: '',
      category: '',
      link: '',
      purchased: false,
    });
    setEditingId(null);
    setShowForm(false);
  };

  if (!currentTrip) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center">
          <ShoppingBag className="w-16 h-16 mx-auto text-gray-400 dark:text-[#7e8fb8] mb-4" />
          <h2 className="text-xl font-semibold text-gray-700 dark:text-[#d3dbf0] mb-2">{t('No Trip Selected')}</h2>
          <p className="text-gray-500 dark:text-[#97a6c9]">{t('Create a new trip to add shopping items')}</p>
        </div>
      </div>
    );
  }

  const groupedByCategory = items.reduce((acc, item) => {
    if (!acc[item.category]) {
      acc[item.category] = [];
    }
    acc[item.category].push(item);
    return acc;
  }, {} as Record<string, ShoppingItem[]>);

  const purchasedCount = items.filter(i => i.purchased).length;

  return (
    <div className="space-y-6 max-w-full overflow-x-hidden">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-[#eef2ff]">{t('Shopping List')}</h2>
          <p className="text-sm text-gray-600 dark:text-[#b4c0de] mt-1">
            {purchasedCount} {t('of')} {items.length} {t('items purchased')}
          </p>
        </div>
        <button
          onClick={() => setShowForm(true)}
          className="flex items-center gap-2 px-4 py-2 bg-purple-400 text-white rounded-lg hover:bg-purple-500 transition-colors"
        >
          <Plus className="w-5 h-5" />
          <span className="hidden sm:inline">{t('Add Item')}</span>
          <span className="sm:hidden">{t('Add')}</span>
        </button>
      </div>

      {/* Form Modal */}
      {showForm && (
        <div className="fixed inset-0 bg-gray-400/30 dark:bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => { setShowForm(false); resetForm(); }}>
          <div className="bg-white dark:bg-[#1a2748] rounded-lg shadow-xl max-w-md w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-[#2f4069]">
              <h3 className="text-lg font-semibold">
                {editingId ? t('Edit Item') : t('Add Item')}
              </h3>
              <button onClick={resetForm} className="text-gray-400 dark:text-[#7e8fb8] hover:text-gray-600 dark:hover:text-[#b4c0de]">
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <form onSubmit={handleSubmit} className="p-4 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-[#d3dbf0] mb-1">{t('Item Name')}</label>
                <input
                  type="text"
                  required
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-[#3a4f7d] rounded-lg focus:ring-2 focus:ring-purple-400 focus:border-transparent"
                  placeholder="Item name"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-[#d3dbf0] mb-1">{t('Category')}</label>
                <input
                  type="text"
                  required
                  value={formData.category}
                  onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-[#3a4f7d] rounded-lg focus:ring-2 focus:ring-purple-400 focus:border-transparent"
                  placeholder="e.g., Souvenirs, Clothing, Electronics"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-[#d3dbf0] mb-1">{t('Link (optional)')}</label>
                <input
                  type="url"
                  value={formData.link || ''}
                  onChange={(e) => setFormData({ ...formData, link: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-[#3a4f7d] rounded-lg focus:ring-2 focus:ring-purple-400 focus:border-transparent"
                  placeholder="https://example.com/product"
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

      {/* Shopping Items by Category */}
      <div className="space-y-6">
        {Object.entries(groupedByCategory).length === 0 ? (
          <div className="text-center py-12 bg-white dark:bg-[#1a2748] rounded-lg border border-gray-200 dark:border-[#2f4069]">
            <p className="text-gray-500 dark:text-[#97a6c9]">{t('No shopping items added yet')}</p>
          </div>
        ) : (
          Object.entries(groupedByCategory)
            .sort(([catA], [catB]) => catA.localeCompare(catB))
            .map(([category, categoryItems]) => (
              <div key={category} className="bg-white dark:bg-[#1a2748] rounded-lg shadow-sm border border-gray-200 dark:border-[#2f4069] overflow-hidden">
                <div className={`px-4 py-3 border-b ${getCategoryColor(category)} bg-opacity-50`}>
                  <h3 className="font-semibold capitalize">{category}</h3>
                </div>
                <div className="divide-y divide-gray-100 dark:divide-[#26355c]">
                  {categoryItems.map(item => (
                    <div
                      key={item.id}
                      className={`p-4 flex items-center justify-between gap-3 transition-all ${
                        item.purchased ? 'bg-green-50 dark:bg-green-500/10' : 'bg-white dark:bg-[#1a2748]'
                      }`}
                    >
                      <div className="flex-1 min-w-0">
                        <h4 className={`font-medium truncate ${item.purchased ? 'line-through text-gray-500 dark:text-[#97a6c9]' : 'text-gray-900 dark:text-[#eef2ff]'}`}>
                          {item.name}
                        </h4>
                        {item.link && (
                          <a
                            href={item.link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-purple-600 dark:text-purple-300 hover:underline mt-1"
                          >
                            <LinkIcon className="w-3 h-3" />
                            View Link
                          </a>
                        )}
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <button
                          onClick={() => togglePurchased(item)}
                          className={`flex items-center gap-1 px-2 sm:px-3 py-1 rounded-full text-xs sm:text-sm transition-colors ${
                            item.purchased
                              ? 'bg-green-600 text-white'
                              : 'bg-gray-200 dark:bg-[#2a3a66] text-gray-700 dark:text-[#d3dbf0] hover:bg-gray-300 dark:hover:bg-[#35497c]'
                          }`}
                        >
                          <Check className="w-3 h-3 sm:w-4 sm:h-4" />
                          <span className="hidden sm:inline">{item.purchased ? t('Purchased') : t('Mark')}</span>
                        </button>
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
                  ))}
                </div>
              </div>
            ))
        )}
      </div>
    </div>
  );
}
