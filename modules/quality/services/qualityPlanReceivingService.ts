import { deleteDoc, setDoc } from 'firebase/firestore';
import { storageService } from '@/services/storageService';
import type { QualityPhotoRef } from '../model';
import {
  QMS_COLLECTIONS,
  activeTenantId,
  assertAnyQualityPermission,
  currentQualityActor,
  listByTenant,
  qmsDoc,
  stampTenant,
} from './qualityGateway';

export interface QualityPlanReceivingComponentInput {
  id: string;
  name: string;
  code: string;
  quantity: number;
  imageRef?: QualityPhotoRef;
  imageFile?: File;
  removeImage?: boolean;
}

export interface QualityPlanReceiving {
  id: string;
  tenantId: string;
  productId: string;
  productName: string;
  productCode: string;
  lineId?: string;
  lineName?: string;
  components: Array<{
    id: string;
    name: string;
    code: string;
    quantity: number;
    imageRef?: QualityPhotoRef;
  }>;
  createdByUid: string;
  createdByName: string;
  updatedByUid?: string;
  updatedByName?: string;
}

export interface QualityPlanReceivingSaveInput {
  productId: string;
  productName: string;
  productCode: string;
  lineId?: string;
  lineName?: string;
  components: QualityPlanReceivingComponentInput[];
}

const safeDocId = (value: string) => String(value || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_');

/** storage.rules grants incoming-quality managers upload rights on this prefix only. */
const planReceivingPhotoDocId = (planId: string, componentId: string) =>
  `plan_receiving_${planId}_${safeDocId(componentId) || 'part'}`;

export const qualityPlanReceivingService = {
  async list(): Promise<QualityPlanReceiving[]> {
    assertAnyQualityPermission(['quality.incoming.view', 'quality.settings.view', 'quality.settings.manage']);
    return listByTenant<QualityPlanReceiving>(QMS_COLLECTIONS.PLAN_RECEIVING, activeTenantId());
  },

  async save(input: QualityPlanReceivingSaveInput): Promise<QualityPlanReceiving> {
    assertAnyQualityPermission(['quality.incoming.manage', 'quality.settings.manage']);
    const tenantId = activeTenantId();
    const productId = safeDocId(input.productId);
    if (!productId) throw new Error('اختر المنتج.');
    if (!input.productName.trim()) throw new Error('اسم المنتج مطلوب.');
    if (!input.components.length) throw new Error('أضف جزءًا واحدًا على الأقل.');

    const planId = `${safeDocId(tenantId)}__${productId}`;
    const existing = await this.list().then((plans) => plans.find((plan) => plan.id === planId));
    const actor = currentQualityActor();
    const components: QualityPlanReceiving['components'] = [];
    const replacedPaths: string[] = [];

    for (const component of input.components) {
      const name = component.name.trim();
      if (!name) throw new Error('اسم الجزء مطلوب.');
      const quantity = Number(component.quantity);
      if (!Number.isFinite(quantity) || quantity < 1) throw new Error(`العدد للجزء «${name}» غير صالح.`);

      let imageRef = component.removeImage ? undefined : component.imageRef;
      if (component.imageRef?.storagePath && (component.removeImage || component.imageFile)) {
        replacedPaths.push(component.imageRef.storagePath);
      }
      if (component.imageFile) {
        const uploaded = await storageService.uploadImage(
          component.imageFile,
          'quality',
          planReceivingPhotoDocId(planId, component.id),
          { companyId: tenantId },
        );
        imageRef = { storagePath: uploaded.storagePath, imageUrl: uploaded.imageUrl, createdAt: uploaded.createdAt };
      }

      components.push({
        id: safeDocId(component.id) || `part_${Date.now()}_${components.length}`,
        name,
        code: component.code.trim(),
        quantity,
        ...(imageRef ? { imageRef } : {}),
      });
    }

    const payload = stampTenant({
      moduleSource: 'qms',
      productId: input.productId,
      productName: input.productName.trim(),
      productCode: input.productCode.trim(),
      ...(input.lineId ? { lineId: input.lineId, lineName: input.lineName?.trim() || '' } : {}),
      components,
      createdByUid: existing?.createdByUid || actor.uid,
      createdByName: existing?.createdByName || actor.name,
      updatedByUid: actor.uid,
      updatedByName: actor.name,
    });
    await setDoc(qmsDoc(QMS_COLLECTIONS.PLAN_RECEIVING, planId), payload, { merge: true });
    // Old photos go only after the plan is saved, so a failed save never leaves it pointing at a deleted file.
    for (const path of replacedPaths) await storageService.deleteFile(path).catch(() => {});
    return { id: planId, ...payload };
  },

  async remove(planId: string): Promise<void> {
    assertAnyQualityPermission(['quality.incoming.manage', 'quality.settings.manage']);
    const plans = await this.list();
    const plan = plans.find((item) => item.id === planId);
    if (!plan) throw new Error('خطة الاستلام غير موجودة.');
    for (const component of plan.components) {
      if (component.imageRef?.storagePath) await storageService.deleteFile(component.imageRef.storagePath).catch(() => {});
    }
    await deleteDoc(qmsDoc(QMS_COLLECTIONS.PLAN_RECEIVING, planId));
  },
};
