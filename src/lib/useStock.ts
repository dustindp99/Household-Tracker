import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert } from 'react-native';

import { errorMessage } from './households';
import { adjustQuantity, type Item, setInStock } from './items';

type Change = { item: Item; update: Partial<Item>; save: () => Promise<unknown> };

// Shows a stock change immediately, saves it, and puts the screen back if saving fails.
export function useStockChange(householdId: string) {
  const queryClient = useQueryClient();
  const itemsKey = ['households', householdId, 'items'];
  const mutationKey = ['stock', householdId];

  const mutation = useMutation({
    mutationKey,
    mutationFn: (change: Change) => change.save(),
    onMutate: async ({ item, update }) => {
      await queryClient.cancelQueries({ queryKey: itemsKey });
      queryClient.setQueryData<Item[]>(itemsKey, (items) =>
        items?.map((candidate) => (candidate.id === item.id ? { ...candidate, ...update } : candidate)),
      );
    },
    onError: (error) => Alert.alert("That change didn't save", errorMessage(error)),
    onSettled: () => {
      // Refetch once the last of a burst of taps has finished, not after each one.
      if (queryClient.isMutating({ mutationKey }) === 1) {
        queryClient.invalidateQueries({ queryKey: ['households', householdId] });
      }
    },
  });

  return {
    adjust(item: Item, delta: number) {
      const quantity = Math.max((item.quantity ?? 0) + delta, 0);
      mutation.mutate({
        item,
        update: { quantity, ...(delta > 0 && { marked_low: false }) },
        save: () => adjustQuantity(item.id, delta),
      });
    },
    setInStock(item: Item, inStock: boolean) {
      mutation.mutate({
        item,
        update: { in_stock: inStock, ...(inStock && { marked_low: false }) },
        save: () => setInStock(item.id, inStock),
      });
    },
  };
}
