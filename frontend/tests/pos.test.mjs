import test from "node:test";
import assert from "node:assert/strict";

import {
  addInventoryItemToPOSInstance,
  buildPOSSearchPatch,
  createNextPOSBillInstance,
  deletePOSBillFromInstance,
  findInventoryMatches,
  findInventoryItemsByBarcode,
  getPOSBillSummary,
  makePOSInstance,
  normalizePOSQuantity,
  normalizePOSState
} from "../lib/cinchpos/pos.js";

const inventoryItems = [
  {
    id: "item-1",
    itemName: "Green Tea",
    barcodes: ["12345", "00012345"],
    mrp: 40,
    inclusivePrice: 36,
    gstRate: 18
  },
  {
    id: "item-2",
    itemName: "Milk",
    barcodes: ["778899"],
    mrp: 60,
    inclusivePrice: 54,
    gstRate: 5
  },
  {
    id: "item-3",
    itemName: "Milk Large",
    barcodes: ["778899"],
    mrp: 70,
    inclusivePrice: 64,
    gstRate: 5
  }
];

test("findInventoryItemsByBarcode matches direct and normalized barcode values", () => {
  const matches = findInventoryItemsByBarcode(inventoryItems, "00012345");
  assert.equal(matches.length, 1);
  assert.equal(matches[0].itemName, "Green Tea");
});

test("buildPOSSearchPatch surfaces a clear chooser when one barcode maps to multiple items", () => {
  const patch = buildPOSSearchPatch(inventoryItems, "778899");
  assert.equal(patch.matchMode, "barcode");
  assert.equal(patch.matches.length, 2);
  assert.match(patch.matchMessage, /Choose the correct item/i);
});

test("findInventoryMatches ranks typed product names before unrelated inventory", () => {
  const matches = findInventoryMatches([
    { id: "item-vaseline", itemName: "Vaseline deep moisture 90ml", barcodes: ["8901030978449"] },
    { id: "item-amul-milk", itemName: "Amul Milk 500ml", barcodes: ["11111"] },
    { id: "item-amul-butter", itemName: "Amul Butter", barcodes: ["22222"] },
    { id: "item-parle", itemName: "Parle-G Biscuit", barcodes: ["33333"] }
  ], "Am");

  assert.deepEqual(matches.map((item) => item.itemName), ["Amul Butter", "Amul Milk 500ml"]);
});

test("findInventoryMatches still supports barcode prefix lookup for scanners", () => {
  const matches = findInventoryMatches(inventoryItems, "00012");

  assert.equal(matches.length, 1);
  assert.equal(matches[0].itemName, "Green Tea");
});

test("addInventoryItemToPOSInstance increments quantity instead of duplicating the line item", () => {
  let instance = makePOSInstance("posForm");
  instance = addInventoryItemToPOSInstance(instance, inventoryItems[0]);
  instance = addInventoryItemToPOSInstance(instance, inventoryItems[0]);
  const bill = instance.bills[0];

  assert.equal(bill.items.length, 1);
  assert.equal(bill.items[0].quantity, 2);
});

test("addInventoryItemToPOSInstance keeps inventory ids on bill line items", () => {
  let instance = makePOSInstance("posForm");
  instance = addInventoryItemToPOSInstance(instance, inventoryItems[0]);
  const lineItem = instance.bills[0].items[0];

  assert.equal(lineItem.inventoryItemId, "item-1");
  assert.equal(lineItem.itemId, "item-1");
});

test("deletePOSBillFromInstance switches focus to a remaining bill", () => {
  let instance = makePOSInstance("posForm");
  instance = createNextPOSBillInstance(instance, "posForm");
  instance = createNextPOSBillInstance(instance, "posForm");

  const activeBillId = instance.bills[1].id;
  instance = { ...instance, activeBillId };

  const result = deletePOSBillFromInstance(instance, activeBillId);

  assert.equal(result.didDelete, true);
  assert.equal(result.nextInstance.bills.length, 2);
  assert.notEqual(result.nextInstance.activeBillId, activeBillId);
});

test("deletePOSBillFromInstance renumbers remaining bill tabs", () => {
  let instance = makePOSInstance("workspacePosForm");
  instance = createNextPOSBillInstance(instance, "workspacePosForm");
  instance = createNextPOSBillInstance(instance, "workspacePosForm");
  instance = createNextPOSBillInstance(instance, "workspacePosForm");

  const result = deletePOSBillFromInstance(instance, "workspacePosForm-bill-1");
  const nextInstance = createNextPOSBillInstance(result.nextInstance, "workspacePosForm");

  assert.deepEqual(result.nextInstance.bills.map((bill) => bill.label), ["Bill 1", "Bill 2", "Bill 3"]);
  assert.deepEqual(result.nextInstance.bills.map((bill) => bill.id), ["workspacePosForm-bill-1", "workspacePosForm-bill-2", "workspacePosForm-bill-3"]);
  assert.equal(nextInstance.bills.at(-1).label, "Bill 4");
});

test("normalizePOSState resets persisted single bill labels to Bill 1", () => {
  const state = normalizePOSState({
    workspacePosForm: {
      bills: [{ id: "workspacePosForm-bill-6", label: "Bill 6", items: [], customer: { phone: "9999999999" } }],
      activeBillId: "workspacePosForm-bill-6",
      counter: 6
    }
  });

  assert.equal(state.workspacePosForm.bills.length, 1);
  assert.equal(state.workspacePosForm.bills[0].id, "workspacePosForm-bill-1");
  assert.equal(state.workspacePosForm.bills[0].label, "Bill 1");
  assert.equal(state.workspacePosForm.activeBillId, "workspacePosForm-bill-1");
  assert.equal(state.workspacePosForm.counter, 1);
  assert.equal(state.workspacePosForm.bills[0].customer.phone, "9999999999");
});

test("getPOSBillSummary totals quantity, taxable value, GST, and grand total", () => {
  let instance = makePOSInstance("posForm");
  instance = addInventoryItemToPOSInstance(instance, inventoryItems[0]);
  instance = addInventoryItemToPOSInstance(instance, inventoryItems[1]);

  const summary = getPOSBillSummary(instance.bills[0].items);

  assert.equal(summary.quantity, 2);
  assert.ok(summary.subtotal > 0);
  assert.ok(summary.gst > 0);
  assert.equal(Number(summary.total.toFixed(2)), 90);
});

test("findInventoryItemsByBarcode scales to 5,000 items in sub-millisecond lookup time", () => {
  const largeCatalog = Array.from({ length: 5000 }, (_, i) => ({
    id: `item-${i}`,
    itemName: `Product Item ${i}`,
    barcodes: [`890100000${i}`, `PLU${i}`],
    inclusivePrice: 100 + (i % 50),
    gstRate: 18
  }));

  const start = performance.now();
  for (let scan = 0; scan < 100; scan += 1) {
    const matches = findInventoryItemsByBarcode(largeCatalog, `890100000${scan * 40}`);
    assert.equal(matches.length, 1);
    assert.equal(matches[0].id, `item-${scan * 40}`);
  }
  const duration = performance.now() - start;
  // 100 barcode lookups in a 5,000 item catalog must take well under 50ms total (< 0.5ms per lookup)
  assert.ok(duration < 50, `100 lookups took ${duration.toFixed(2)}ms, expected < 50ms`);
});

test("buildPOSSearchPatch returns immediate barcode match for scanned item", () => {
  const patch = buildPOSSearchPatch(inventoryItems, "12345");
  assert.equal(patch.matchMode, "barcode");
  assert.equal(patch.matches.length, 1);
  assert.equal(patch.matches[0].itemName, "Green Tea");
});

test("normalizePOSQuantity makes an empty committed quantity one", () => {
  assert.equal(normalizePOSQuantity(""), 1);
  assert.equal(normalizePOSQuantity("21"), 21);
  assert.equal(normalizePOSQuantity("0"), 1);
});
