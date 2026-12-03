export interface InjectionShiftOption {
  id: string;
  name: string;
  isActive: boolean;
}

export interface InjectionProductionInput {
  id?: string;
  machineId: string;
  itemId: string;
  date: string;
  shift: string;
  totalQuantity: number;
  notes: string;
}

export interface InjectionProductionRecord extends InjectionProductionInput {
  id: string;
  tenantId: string;
  machineName: string;
  itemName: string;
  moduleSource: 'injection';
  createdByUid: string;
  createdByName: string;
  updatedByUid: string;
  updatedByName: string;
}
