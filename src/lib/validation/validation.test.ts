import { describe, expect, it } from "vitest";
import { blockTaskSchema, createTaskSchema } from "./tasks";
import { evidenceMetadataSchema } from "./evidence";
import { validationSchema } from "./validations";

describe("regras de validação operacional", () => {
  it("exige fundamentação numa rejeição", () => {
    expect(
      validationSchema.safeParse({ decision: "rejeitada", note: "" }).success,
    ).toBe(false);
    expect(
      validationSchema.safeParse({
        decision: "rejeitada",
        note: "Trabalho incompleto",
      }).success,
    ).toBe(true);
  });

  it("exige descrição para um bloqueio com motivo Outro", () => {
    expect(
      blockTaskSchema.safeParse({ reason: "outro", details: "" }).success,
    ).toBe(false);
    expect(
      blockTaskSchema.safeParse({
        reason: "outro",
        details: "Acesso condicionado",
      }).success,
    ).toBe(true);
  });

  it("aceita prova sem localização quando recusada", () => {
    expect(
      evidenceMetadataSchema.safeParse({
        locationStatus: "recusada",
        latitude: null,
        longitude: null,
        locationAccuracy: null,
      }).success,
    ).toBe(true);
  });

  it("exige coordenadas quando a localização foi autorizada", () => {
    expect(
      evidenceMetadataSchema.safeParse({
        locationStatus: "autorizada",
        latitude: null,
        longitude: null,
        locationAccuracy: null,
      }).success,
    ).toBe(false);
  });

  it("rejeita uma tarefa associada a uma ordem inválida", () => {
    expect(
      createTaskSchema.safeParse({
        workOrderId: "inválido",
        title: "Tarefa",
        priority: "media",
      }).success,
    ).toBe(false);
  });
});
