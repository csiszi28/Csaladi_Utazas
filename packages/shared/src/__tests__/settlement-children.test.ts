import { costGroup } from "../cost-allocation";
import { describe, expect, it } from "vitest";
import { buildCostSettlementStatuses, buildRemainingTransfers, buildSettlementAliasMap, buildTripSettlement } from "../settlement";
import { applySettlementPayments } from "../settlement-payments";

const rates = { HUF: 1 } as Parameters<typeof buildTripSettlement>[1];

const participants = [
  { id: "anya", name: "Anya" },
  { id: "apa", name: "Apa" },
  { id: "benett", name: "Benett", isChild: true },
];

describe("elszámolás gyerekkel", () => {
  it("az '1 főre' költség a gyerekre is számít, a részét a felnőttek viszik", () => {
    const settlement = buildTripSettlement(
      {
        participants,
        programs: [],
        costs: [
          {
            id: "c1",
            title: "Belépő",
            amount: 1000,
            currency: "HUF",
            amountScope: "PER_PERSON",
            paidByFamilyMemberId: "anya",
          },
        ],
      },
      rates
    );

    // 3 fő × 1000 = 3000 Ft (nem 2000): Anya fizette, Anya és Apa fele-fele viseli
    const anya = settlement.balances.find((b) => b.id === "anya")!;
    const apa = settlement.balances.find((b) => b.id === "apa")!;
    expect(anya.balanceHuf).toBe(1500);
    expect(apa.balanceHuf).toBe(-1500);
    expect(settlement.balances.some((b) => b.id === "benett")).toBe(false);
  });

  it("az összesen megadott költség összege nem változik", () => {
    const settlement = buildTripSettlement(
      {
        participants,
        programs: [],
        costs: [
          {
            id: "c1",
            title: "Szállás",
            amount: 3000,
            currency: "HUF",
            amountScope: "TOTAL",
            paidByFamilyMemberId: "anya",
          },
        ],
      },
      rates
    );
    expect(settlement.balances.find((b) => b.id === "apa")!.balanceHuf).toBe(-1500);
  });
});

describe("elszámolás azonos fiókhoz kötött profilokkal", () => {
  // Két háztartás ugyanazt a személyt (fiók "u-anya") külön profilként tartja számon
  const dup = [
    { id: "anya-a", name: "Anya", linkedUserId: "u-anya", ownerUserId: "u-anya" },
    { id: "anya-b", name: "Anya", linkedUserId: "u-anya", ownerUserId: "u-apa" },
    { id: "apa", name: "Apa", linkedUserId: "u-apa", ownerUserId: "u-apa" },
  ];

  it("egy személyként számol, és az '1 főre' költség nem duplázódik", () => {
    const s = buildTripSettlement(
      {
        participants: dup,
        programs: [],
        costs: [
          {
            id: "c1",
            title: "Belépő",
            amount: 1000,
            currency: "HUF",
            amountScope: "PER_PERSON",
            paidByFamilyMemberId: "anya-a",
          },
        ],
      },
      rates
    );
    expect(s.balances).toHaveLength(2);
    expect(s.balances.find((b) => b.id === "anya-b")!.balanceHuf).toBe(1000);
    expect(s.balances.find((b) => b.id === "apa")!.balanceHuf).toBe(-1000);
    expect(s.transfers).toEqual([
      expect.objectContaining({ fromId: "apa", toId: "anya-b", amountHuf: 1000 }),
    ]);
  });

  it("a szállás résztvevői nem számolódnak kétszer", () => {
    const s = buildTripSettlement(
      {
        participants: dup,
        programs: [],
        accommodations: [{ id: "a1", participantIds: ["anya-a", "anya-b", "apa"] }],
        costs: [
          { id: "c1", title: "Szállás", amount: 2000, currency: "HUF", accommodationId: "a1", paidByFamilyMemberId: "apa" },
        ],
      },
      rates
    );
    expect(s.balances.find((b) => b.id === "apa")!.balanceHuf).toBe(1000);
  });

  it("a másik profilra rögzített kifizetés is levonódik", () => {
    const aliases = buildSettlementAliasMap(dup);
    const rest = applySettlementPayments(
      [{ fromId: "apa", fromName: "Apa", toId: "anya-b", toName: "Anya", amountHuf: 1000 }],
      [{ fromFamilyMemberId: "apa", toFamilyMemberId: "anya-a", amountHuf: 400 }],
      aliases
    );
    expect(rest[0]!.amountHuf).toBe(600);
  });
});

describe("gyerek részét a szülő viszi", () => {
  const family = [
    { id: "zsolt", name: "Zsolt", linkedUserId: "u-zsolt", ownerUserId: "u-zsolt" },
    { id: "gyerek", name: "Gyerek", isChild: true, ownerUserId: "u-zsolt" },
    { id: "b1", name: "B1", linkedUserId: "u-b1", ownerUserId: "u-b1" },
    { id: "b2", name: "B2", linkedUserId: "u-b2", ownerUserId: "u-b2" },
  ];

  it("a többiek a teljes létszámmal osztott összeget fizetik, a gyerek része a szülőé", () => {
    const s = buildTripSettlement(
      {
        participants: family,
        programs: [],
        costs: [
          { id: "c1", title: "Szállás", amount: 4000, currency: "HUF", paidByFamilyMemberId: "zsolt" },
        ],
      },
      rates
    );
    // 4 fő × 1000: Zsolt fizette 4000, magára + gyerekre 2000 jut → +2000
    expect(s.balances.find((b) => b.id === "zsolt")!.balanceHuf).toBe(2000);
    expect(s.balances.find((b) => b.id === "b1")!.balanceHuf).toBe(-1000);
    expect(s.balances.find((b) => b.id === "b2")!.balanceHuf).toBe(-1000);
  });
});

describe("költségenkénti állapot", () => {
  const two = [
    { id: "a", name: "A" },
    { id: "b", name: "B" },
  ];
  const costs = [
    { id: "c1", title: "Egy", amount: 1000, currency: "HUF", paidByFamilyMemberId: "a" },
    { id: "c2", title: "Kettő", amount: 3000, currency: "HUF", paidByFamilyMemberId: "a" },
  ];
  const ctx = { participants: two, programs: [], costs };

  it("a kifizetés sorrendben fedezi a költségeket", () => {
    const st = buildCostSettlementStatuses(ctx, rates, [
      { fromFamilyMemberId: "b", toFamilyMemberId: "a", amountHuf: 500 },
    ]);
    expect(st.map((s) => s.status)).toEqual(["settled", "open"]);
    expect(st[1]!.owedHuf).toBe(1500);
  });

  it("részleges kifizetés", () => {
    const st = buildCostSettlementStatuses(ctx, rates, [
      { fromFamilyMemberId: "b", toFamilyMemberId: "a", amountHuf: 1000 },
    ]);
    expect(st.map((s) => s.status)).toEqual(["settled", "partial"]);
    expect(st[1]!.paidHuf).toBe(500);
  });

  it("ha minden rendezett, minden költség rendezett", () => {
    const st = buildCostSettlementStatuses(ctx, rates, [
      { fromFamilyMemberId: "b", toFamilyMemberId: "a", amountHuf: 2000 },
    ]);
    expect(st.every((s) => s.status === "settled")).toBe(true);
  });
});

describe("költséghez rendelt kifizetés", () => {
  const two = [
    { id: "a", name: "A" },
    { id: "b", name: "B" },
  ];
  const ctx = {
    participants: two,
    programs: [],
    costs: [
      { id: "c1", title: "Egy", amount: 1000, currency: "HUF", paidByFamilyMemberId: "a" },
      { id: "c2", title: "Kettő", amount: 3000, currency: "HUF", paidByFamilyMemberId: "a" },
    ],
  };

  it("a második költség kifizetése nem a sorrendben elsőt jelöli", () => {
    const st = buildCostSettlementStatuses(ctx, rates, [
      { fromFamilyMemberId: "b", toFamilyMemberId: "a", amountHuf: 1500, costId: "c2" },
    ]);
    expect(st.map((s) => s.status)).toEqual(["open", "settled"]);
  });

  it("a költség tartozásán felüli rész az általános kifizetésekhez kerül", () => {
    const st = buildCostSettlementStatuses(ctx, rates, [
      { fromFamilyMemberId: "b", toFamilyMemberId: "a", amountHuf: 700, costId: "c1" },
    ]);
    expect(st[0]!.status).toBe("settled");
    expect(st[1]!.paidHuf).toBe(200);
  });

  it("a fennmaradó átutalásból levonódik a kifizetés", () => {
    const rest = buildRemainingTransfers(
      [{ fromId: "b", fromName: "B", toId: "a", toName: "A", amountHuf: 2000 }],
      [{ fromFamilyMemberId: "b", toFamilyMemberId: "a", amountHuf: 500, costId: "c1" }]
    );
    expect(rest).toEqual([expect.objectContaining({ fromId: "b", toId: "a", amountHuf: 1500 })]);
  });
});

describe("átutalások a fizetők szerint", () => {
  const three = [
    { id: "a", name: "A" },
    { id: "b", name: "B" },
    { id: "c", name: "C" },
  ];

  it("aki két embernek tartozik, annak külön sora van a pontos összegekkel", () => {
    const s = buildTripSettlement(
      {
        participants: three,
        programs: [],
        costs: [
          { id: "c1", title: "Egy", amount: 3000, currency: "HUF", paidByFamilyMemberId: "a" },
          { id: "c2", title: "Kettő", amount: 6000, currency: "HUF", paidByFamilyMemberId: "b" },
        ],
      },
      rates
    );
    const cToA = s.transfers.find((t) => t.fromId === "c" && t.toId === "a");
    const cToB = s.transfers.find((t) => t.fromId === "c" && t.toId === "b");
    expect(cToA?.amountHuf).toBe(1000);
    expect(cToB?.amountHuf).toBe(2000);
  });

  it("aki csak egy embernek tartozik, annak az összege nő az új költséggel", () => {
    const s = buildTripSettlement(
      {
        participants: three,
        programs: [],
        costs: [
          { id: "c1", title: "Egy", amount: 3000, currency: "HUF", paidByFamilyMemberId: "a" },
          { id: "c2", title: "Kettő", amount: 3000, currency: "HUF", paidByFamilyMemberId: "a" },
        ],
      },
      rates
    );
    expect(s.transfers.filter((t) => t.fromId === "c")).toEqual([
      expect.objectContaining({ toId: "a", amountHuf: 2000 }),
    ]);
  });

  it("a tartozás nélküli kifizetés visszajár, a többi sor nem változik", () => {
    const rest = buildRemainingTransfers(
      [{ fromId: "c", fromName: "C", toId: "b", toName: "B", amountHuf: 1000 }],
      [{ fromFamilyMemberId: "c", toFamilyMemberId: "a", amountHuf: 400 }],
      new Map(),
      new Map([["a", "A"]])
    );
    expect(rest).toEqual([
      expect.objectContaining({ fromId: "a", fromName: "A", toId: "c", amountHuf: 400 }),
      expect.objectContaining({ fromId: "c", toId: "b", amountHuf: 1000 }),
    ]);
  });
});

describe("költségenkénti (bruttó) kifizetés oda-vissza tartozásnál", () => {
  const names = ["zsolt", "adri", "attila", "agi", "sihu", "ildi", "netti", "d"];
  const people = names.map((id) => ({ id, name: id, linkedUserId: `u-${id}`, ownerUserId: `u-${id}` }));
  const ctx = {
    participants: [...people, { id: "gyerek", name: "Gyerek", isChild: true, ownerUserId: "u-zsolt" }],
    programs: [],
    costs: [
      { id: "szallas", title: "Szállás", amount: 657594, currency: "HUF", paidByFamilyMemberId: "zsolt" },
      { id: "transzfer", title: "Transzfer", amount: 13500, currency: "HUF", paidByFamilyMemberId: "adri" },
    ],
  };
  const pay = (from: string, to: string, amountHuf: number, costId?: string) => ({
    fromFamilyMemberId: from,
    toFamilyMemberId: to,
    amountHuf,
    costId,
  });
  const payments = [
    ...["adri", "sihu", "ildi", "netti", "d"].map((id) => pay(id, "zsolt", 73066, "szallas")),
    pay("zsolt", "adri", 3000, "transzfer"),
  ];
  const remaining = (list: ReturnType<typeof pay>[]) => {
    const s = buildTripSettlement(ctx, rates);
    return buildRemainingTransfers(s.transfers, list)
      .map((t) => `${t.fromId}>${t.toId}:${t.amountHuf}`)
      .sort();
  };

  it("mindenkinek költségenként külön sora marad, duplázás nélkül", () => {
    expect(remaining(payments)).toEqual(
      [
        "agi>adri:1500",
        "agi>zsolt:73066",
        "attila>adri:1500",
        "attila>zsolt:73066",
        "d>adri:1500",
        "ildi>adri:1500",
        "netti>adri:1500",
        "sihu>adri:1500",
      ].sort()
    );
  });

  it("ha csak az egyik irány van bruttóban kifizetve, a másik irány visszajár", () => {
    expect(remaining([pay("adri", "zsolt", 73066, "szallas")])).toContain("zsolt>adri:3000");
  });

  it("a nettósított átutalás kifizetése mindkét költséget rendezi a pár között", () => {
    const st = buildCostSettlementStatuses(ctx, rates, [pay("adri", "zsolt", 70066)]);
    const leftOf = (costId: string, id: string) => {
      const d = st.find((c) => c.costId === costId)!.debtors.find((x) => x.id === id)!;
      return d.amountHuf - d.paidHuf;
    };
    expect(leftOf("szallas", "adri")).toBe(0);
    expect(leftOf("transzfer", "zsolt")).toBe(0);
    expect(leftOf("szallas", "attila")).toBe(73066);
  });
});

describe("költséglista szűrőcsoportja", () => {
  it("a kapcsolat nélküli szállás kategóriájú költség a szállásokhoz tartozik", () => {
    expect(costGroup({ category: "ACCOMMODATION" })).toBe("accommodation");
  });

  it("a programhoz kapcsolt költség program marad, a többi utazás", () => {
    expect(costGroup({ category: "ACCOMMODATION", programId: "p1" })).toBe("program");
    expect(costGroup({ category: "OTHER", accommodationId: "a1" })).toBe("accommodation");
    expect(costGroup({ category: "TRANSPORT" })).toBe("trip");
  });
});
