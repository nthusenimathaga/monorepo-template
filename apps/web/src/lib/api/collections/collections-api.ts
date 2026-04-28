import type { HttpClient } from '../core/http';
import type {
    ApiRequestOptions,
    Collection,
    CollectionRecord,
    CreateCollectionInput,
    CreateFieldInput,
    CreateRecordInput,
    Field,
    UpdateCollectionInput,
    UpdateFieldInput,
    UpdateRecordInput,
} from '../types/contracts';

type JsonRequester =
    | Pick<HttpClient, 'requestJson'>
    | {
        requestJson: <T>(path: string, options?: ApiRequestOptions) => Promise<T>;
    };

export class CollectionsApi {
    constructor(private readonly http: JsonRequester) { }

    listCollections(opts?: { limit?: number; offset?: number }): Promise<{ collections: Collection[] }> {
        const q = new URLSearchParams();
        if (opts?.limit !== undefined) q.set('limit', String(opts.limit));
        if (opts?.offset !== undefined) q.set('offset', String(opts.offset));
        const query = q.toString();
        return this.http.requestJson(`/api/collections${query ? `?${query}` : ''}`);
    }

    getCollection(collectionId: string): Promise<{ collection: Collection; fields: Field[] }> {
        return this.http.requestJson(`/api/collections/${collectionId}`);
    }

    createCollection(body: CreateCollectionInput): Promise<{ collection: Collection }> {
        return this.http.requestJson('/api/collections', { method: 'POST', body });
    }

    updateCollection(
        collectionId: string,
        body: UpdateCollectionInput,
    ): Promise<{ collection: Collection }> {
        return this.http.requestJson(`/api/collections/${collectionId}`, { method: 'PUT', body });
    }

    deleteCollection(collectionId: string): Promise<void> {
        return this.http.requestJson(`/api/collections/${collectionId}`, { method: 'DELETE' });
    }

    listFields(collectionId: string): Promise<{ fields: Field[] }> {
        return this.http.requestJson(`/api/collections/${collectionId}/fields`);
    }

    createField(collectionId: string, body: CreateFieldInput): Promise<{ field: Field }> {
        return this.http.requestJson(`/api/collections/${collectionId}/fields`, {
            method: 'POST',
            body,
        });
    }

    updateField(
        collectionId: string,
        fieldId: string,
        body: UpdateFieldInput,
    ): Promise<{ field: Field }> {
        return this.http.requestJson(`/api/collections/${collectionId}/fields/${fieldId}`, {
            method: 'PUT',
            body,
        });
    }

    deleteField(collectionId: string, fieldId: string): Promise<void> {
        return this.http.requestJson(`/api/collections/${collectionId}/fields/${fieldId}`, {
            method: 'DELETE',
        });
    }

    listRecords(
        collectionId: string,
        opts?: { limit?: number; offset?: number },
    ): Promise<{ records: CollectionRecord[] }> {
        const q = new URLSearchParams();
        if (opts?.limit !== undefined) q.set('limit', String(opts.limit));
        if (opts?.offset !== undefined) q.set('offset', String(opts.offset));
        const query = q.toString();
        return this.http.requestJson(
            `/api/collections/${collectionId}/records${query ? `?${query}` : ''}`,
        );
    }

    createRecord(
        collectionId: string,
        body: CreateRecordInput,
    ): Promise<{ record: CollectionRecord }> {
        return this.http.requestJson(`/api/collections/${collectionId}/records`, {
            method: 'POST',
            body,
        });
    }

    updateRecord(
        collectionId: string,
        recordId: string,
        body: UpdateRecordInput,
    ): Promise<{ record: CollectionRecord }> {
        return this.http.requestJson(
            `/api/collections/${collectionId}/records/${recordId}`,
            { method: 'PUT', body },
        );
    }

    deleteRecord(collectionId: string, recordId: string): Promise<void> {
        return this.http.requestJson(
            `/api/collections/${collectionId}/records/${recordId}`,
            { method: 'DELETE' },
        );
    }
}
