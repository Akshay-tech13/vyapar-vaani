/**
 * Vyapar Vaani - Demo Seed Data & Quick Commands
 *
 * Pure vanilla JavaScript (no ES6 modules, no external libraries).
 * Exposes window.VV_Seed.
 */
(function (global) {
  "use strict";

  var CUSTOMERS = [
    { id: "c1", name: "Ramesh Sharma", aliases: ["रमेश शर्मा", "रमेश"] },
    { id: "c2", name: "Ramesh Verma", aliases: ["रमेश वर्मा", "रमेश"] },
    { id: "c3", name: "Suresh Gupta", aliases: ["सुरेश गुप्ता", "सुरेश"] },
    { id: "c4", name: "Mohan Lal", aliases: ["मोहन लाल", "मोहन"] },
    { id: "c5", name: "Sunita Devi", aliases: ["सुनीता देवी", "सुनीता"] }
  ];

  var OPENING_BALANCES = [
    { id: "tx_seed_1", customerId: "c3", amount: 500, daysAgo: 25 },
    { id: "tx_seed_2", customerId: "c4", amount: 300, daysAgo: 15 },
    { id: "tx_seed_3", customerId: "c1", amount: 450, daysAgo: 5 }
  ];

  var PRODUCTS = [
    {
      id: "p1",
      name: "Cheeni",
      unit: "kg",
      price: 50,
      stock: 25,
      reorderLevel: 5,
      aliases: ["cheeni", "chini", "sugar", "shakkar", "चीनी"]
    },
    {
      id: "p2",
      name: "Tel",
      unit: "litre",
      price: 250,
      stock: 15,
      reorderLevel: 3,
      aliases: ["tel", "oil", "तेल"]
    },
    {
      id: "p3",
      name: "Aata",
      unit: "packet",
      price: 40,
      stock: 30,
      reorderLevel: 8,
      aliases: ["aata", "atta", "flour", "आटा"]
    },
    {
      id: "p4",
      name: "Chawal",
      unit: "kg",
      price: 60,
      stock: 40,
      reorderLevel: 10,
      aliases: ["chawal", "rice", "चावल"]
    },
    {
      id: "p5",
      name: "Dal",
      unit: "kg",
      price: 120,
      stock: 6,
      reorderLevel: 5,
      aliases: ["dal", "daal", "दाल"]
    },
    {
      id: "p6",
      name: "Chai patti",
      unit: "packet",
      price: 30,
      stock: 20,
      reorderLevel: 5,
      aliases: ["chai patti", "chai", "tea", "चाय पत्ती", "चाय"]
    },
    {
      id: "p7",
      name: "Sabun",
      unit: "piece",
      price: 35,
      stock: 30,
      reorderLevel: 8,
      aliases: ["sabun", "soap", "साबुन"]
    },
    {
      id: "p8",
      name: "Namak",
      unit: "packet",
      price: 20,
      stock: 25,
      reorderLevel: 5,
      aliases: ["namak", "salt", "नमक"]
    }
  ];

  var QUICK_COMMANDS = [
    {
      label: "Suresh udhaar ₹350",
      text: "Suresh ko 2 kilo cheeni aur 1 litre tel diye, 350 rupaye udhaar"
    },
    {
      label: "Aata cash sale",
      text: "Aaj 12 packet aata beche, 40 rupaye packet"
    },
    {
      label: "Mohan split ₹180",
      text: "Mohan ko 180 ka maal, 100 nakad, 80 udhaar"
    },
    {
      label: "Ramesh ₹200 paid",
      text: "Ramesh ne 200 rupaye diye"
    },
    {
      label: "Nahi",
      text: "nahi"
    },
    {
      label: "Suresh baaki?",
      text: "Suresh ka kitna udhaar baaki hai?"
    },
    {
      label: "Aata stock?",
      text: "Aata kitna bacha hai?"
    },
    {
      label: "Kisse maangne?",
      text: "Kisse paise maangne hain?"
    },
    {
      label: "Aaj summary",
      text: "Aaj ka summary sunao"
    },
    {
      label: "Pichhla hatao",
      text: "Pichhla entry hatao"
    },
    {
      label: "Suresh 500",
      text: "Suresh 500"
    },
    {
      label: "500 udhaar",
      text: "500 rupaye udhaar"
    },
    {
      label: "Split mismatch",
      text: "180 ka maal, 100 nakad, 50 udhaar"
    }
  ];

  var DAY_MS = 24 * 60 * 60 * 1000;

  function cloneArray(arr) {
    return JSON.parse(JSON.stringify(arr));
  }

  function createInitialTransactions(referenceTimeMs) {
    var now = typeof referenceTimeMs === "number" ? referenceTimeMs : Date.now();
    return OPENING_BALANCES.map(function (ob) {
      return {
        id: ob.id,
        datetime: new Date(now - ob.daysAgo * DAY_MS).toISOString(),
        type: "udhaar",
        customerId: ob.customerId,
        items: [],
        totalAmount: ob.amount,
        cashAmount: 0,
        creditAmount: ob.amount,
        balanceEffect: ob.amount,
        status: "saved",
        proofStatus: "pending",
        transcript: "Opening balance (demo data)",
        utterances: ["Opening balance (demo data)"],
        warnings: [],
        voiceClipId: null,
        linkedTransactionId: null
      };
    });
  }

  global.VV_Seed = {
    customers: cloneArray(CUSTOMERS),
    products: cloneArray(PRODUCTS),
    openingBalances: cloneArray(OPENING_BALANCES),
    quickCommands: cloneArray(QUICK_COMMANDS),
    createInitialTransactions: createInitialTransactions
  };
})(window);
