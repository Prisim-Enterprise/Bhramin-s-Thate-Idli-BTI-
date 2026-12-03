import { cloudStore } from './cloudStore'
import { itemKey } from './inventory'
import type { PosItemSale } from '../lib/api'

// POS phase 5: what goes into one plate of each menu item (its recipe), so POS sales give the food cost of each item
// and the raw materials they should have used. Recipes are the company's (Central Kitchen), one per POS menu item.

export type RecipeLine = { item: string; unit: string; qty: number } // raw material, its stock unit, amount per plate
export type Recipe = { id: string /* the POS menu item id */; name: string; lines: RecipeLine[]; updatedBy: string; updatedAt: string }

const store = cloudStore<Recipe>('prisim.posRecipes', { kind: 'posRecipes', idOf: (r) => r.id })
export const useRecipes = store.use

export function saveRecipe(r: Recipe) {
  const lines = r.lines.filter((l) => l.item.trim() && l.qty > 0).map((l) => ({ item: l.item.trim(), unit: l.unit.trim(), qty: l.qty }))
  return store.set([{ ...r, lines }, ...store.get().filter((x) => x.id !== r.id)])
}

const r2 = (n: number) => Math.round(n * 100) / 100
const r3 = (n: number) => Math.round(n * 1000) / 1000

/** Cost of one plate at the given rates (₹ per stock unit). Lines with no rate are listed as missing. */
export function plateCost(recipe: Recipe | undefined, rate: (item: string, unit: string) => number): { cost: number; missing: string[] } {
  if (!recipe?.lines.length) return { cost: 0, missing: [] }
  let cost = 0
  const missing: string[] = []
  for (const l of recipe.lines) {
    const r = rate(l.item, l.unit)
    if (!r) missing.push(l.item)
    cost += r * l.qty
  }
  return { cost: r2(cost), missing }
}

export type ItemCost = {
  id: string; name: string; qty: number; sales: number // sales: as priced on the menu, ₹ (before bill discounts)
  plate: number; cost: number; pct: number | null; hasRecipe: boolean; missing: string[]
}

/** Food cost item by item from POS sales (all order sources together). */
export function itemCosts(sales: PosItemSale[], recipes: Recipe[], rate: (item: string, unit: string) => number): ItemCost[] {
  const by = new Map<string, { id: string; name: string; qty: number; value: number }>()
  for (const s of sales) {
    const k = s.id || s.name
    const row = by.get(k) ?? { id: s.id, name: s.name, qty: 0, value: 0 }
    row.qty += s.qty; row.value += s.value
    by.set(k, row)
  }
  return [...by.values()].map((s) => {
    const recipe = recipes.find((r) => r.id === s.id)
    const { cost: plate, missing } = plateCost(recipe, rate)
    const sales = s.value / 100, cost = r2(plate * s.qty)
    return { id: s.id, name: s.name, qty: s.qty, sales, plate, cost, pct: sales && recipe?.lines.length ? r2((cost / sales) * 100) : null, hasRecipe: !!recipe?.lines.length, missing }
  }).sort((a, b) => b.sales - a.sales)
}

export type MaterialUse = { key: string; item: string; unit: string; used: number; byItem: { name: string; qty: number }[] }

/** Raw materials the POS sales should have used, from the recipes. */
export function materialUse(sales: PosItemSale[], recipes: Recipe[]): MaterialUse[] {
  const m = new Map<string, MaterialUse>()
  for (const s of sales) {
    const recipe = recipes.find((r) => r.id === s.id)
    for (const l of recipe?.lines ?? []) {
      const k = itemKey(l.item, l.unit)
      const row = m.get(k) ?? { key: k, item: l.item, unit: l.unit, used: 0, byItem: [] }
      const q = r3(l.qty * s.qty)
      row.used = r3(row.used + q)
      const b = row.byItem.find((x) => x.name === s.name)
      if (b) b.qty = r3(b.qty + q); else row.byItem.push({ name: s.name, qty: q })
      m.set(k, row)
    }
  }
  return [...m.values()].sort((a, b) => a.item.localeCompare(b.item))
}
