import { z } from 'zod';

import {
    ITEM_COPY_CHUNK_CHARS,
    itemAccessSchema,
    itemCopyCellSchema,
    itemCopyManifestSchema,
    itemCopyPlanSchema,
    itemCopyTargetSchema,
    itemExtraOverridesSchema,
    itemGrantStateSchema,
    itemMovePreviewSchema,
    itemRefSchema,
    itemShareStateSchema,
    itemTierSchema
} from '../domain/sharing';
import { featureIdSchema } from '../domain/workspaceRole';

/**
 * Le partage d'un élément et ses restrictions par rôle. Un module transversal :
 * ces commandes prennent toujours le même couple `(feature, itemId)`.
 * L'autorisation ne peut pas être déclarative, la fonctionnalité visée étant
 * une donnée d'entrée : elle est vérifiée en tête de handler.
 */

/** Où cet élément est visible, et pourquoi il ne pourrait pas l'être. */
export const shareGet = {
    command: 'share.get' as const,
    input: itemRefSchema,
    output: itemShareStateSchema
};

/**
 * Projette (ou retire) l'élément dans un espace. Un seul espace par appel : la
 * case de l'écran est la commande, et un échec ne laisse pas les autres dans un
 * état incertain.
 */
export const shareSet = {
    command: 'share.set' as const,
    input: itemRefSchema.extend({
        workspaceId: z.number().int().positive(),
        shared: z.boolean()
    }),
    output: itemShareStateSchema
};

/**
 * Ce que chaque rôle d'un espace voit de cet élément (l'hérité et l'exception).
 * `workspaceId` absent = l'espace actif ; renseigné, n'importe quel espace où
 * l'élément est visible. L'appelant doit en être membre ; y écrire exige
 * `workspace.roles`.
 */
export const itemGrantList = {
    command: 'share.grantList' as const,
    input: itemRefSchema.extend({ workspaceId: z.number().int().positive().optional() }),
    output: itemGrantStateSchema
};

/**
 * Surcharge ce qu'un rôle peut faire sur cet élément, dans l'espace visé
 * (`workspaceId` absent = l'actif). Les deux volets se règlent seuls : un champ
 * omis reste inchangé, comme pour la configuration d'un appareil.
 *
 * `access: null` et `extraOverrides: {}` rendent l'élément à l'héritage : le
 * rôle reprend ce que la fonctionnalité lui donne. Une surcharge va dans les
 * deux sens, le plancher de visibilité mis à part : il faut au moins la lecture
 * sur la fonctionnalité pour que l'élément existe (cf. `itemAccessSchema`).
 *
 * Écrire exige `workspace.roles` sur l'espace visé, ou le champ
 * `itemPermissions` du grant de cette fonctionnalité.
 */
export const itemGrantSet = {
    command: 'share.grantSet' as const,
    input: itemRefSchema
        .extend({
            workspaceId: z.number().int().positive().optional(),
            roleId: z.number().int().positive(),
            access: itemAccessSchema.nullable().optional(),
            /** Remplace l'ensemble des permissions surchargées sur cet élément. */
            extraOverrides: itemExtraOverridesSchema.optional()
        })
        .refine((v) => v.access !== undefined || v.extraOverrides !== undefined, {
            message: 'No grant field provided'
        }),
    output: itemGrantStateSchema
};

/**
 * Ce qu'un déplacement vers cet espace ferait, sans rien écrire : ce qui
 * l'empêche, ce qu'il détruit, les liaisons qui suivent et celles qu'on peut
 * emmener. Le popup de confirmation n'affiche rien d'autre.
 */
export const itemMovePreview = {
    command: 'share.movePreview' as const,
    input: itemRefSchema.extend({ workspaceId: z.number().int().positive() }),
    output: itemMovePreviewSchema
};

/**
 * Déplace l'élément : sa donnée est déchiffrée sous la clé de son espace et
 * re-chiffrée sous celle de la cible. La seule opération du système qui change
 * un blob de clé, et donc la seule qui ne se rejoue pas.
 *
 * Il arrive nu : ses projections, les surcharges de rôle posées dessus, sa route
 * de notification et les liaisons qui le visaient tombent, toutes désignant
 * l'espace qu'il quitte.
 */
export const itemMove = {
    command: 'share.move' as const,
    input: itemRefSchema.extend({ workspaceId: z.number().int().positive() }),
    output: z.object({ workspaceId: z.number().int().positive() })
};

/**
 * Copier un élément vers un autre espace, d'ici ou d'une AUTRE instance. Le
 * même chemin dans les deux cas : la source rend l'élément en clair, par
 * tranches, au navigateur, qui le remet à la destination, laquelle le scelle
 * sous sa propre clé. Les deux serveurs ne se parlent pas, et la moitié
 * « source » ne sait rien de la cible.
 *
 * Les trois premières commandes visent l'espace de l'élément, les quatre
 * suivantes l'espace d'arrivée, porté par l'enveloppe.
 */
export const itemCopyPlan = {
    command: 'share.copyPlan' as const,
    input: itemRefSchema,
    output: itemCopyPlanSchema
};

/**
 * Lit l'élément et le tient prêt, quelques minutes. `locked` : un élément gardé
 * veut le coffre ouvert. `cells` nomme, pour un élément du palier `client`, les
 * colonnes qui voyagent scellées : le navigateur prend alors le paquet entier,
 * les ouvre, les rescelle pour l'arrivée, et annonce à `share.copyBegin` le
 * paquet qu'il a refait.
 */
export const itemCopyExport = {
    command: 'share.copyExport' as const,
    input: itemRefSchema,
    output: itemCopyManifestSchema.extend({
        exportId: z.string().uuid(),
        tier: itemTierSchema,
        cells: z.array(itemCopyCellSchema)
    })
};

/** Une tranche du paquet. La dernière rendue, la source l'oublie. */
export const itemCopyChunk = {
    command: 'share.copyChunk' as const,
    input: z.object({ exportId: z.string().uuid(), index: z.number().int().nonnegative() }),
    output: z.object({ data: z.string().max(ITEM_COPY_CHUNK_CHARS) })
};

export const itemCopyTarget = {
    command: 'share.copyTarget' as const,
    input: z.object({ feature: featureIdSchema, tier: itemTierSchema }),
    output: itemCopyTargetSchema
};

export const itemCopyBegin = {
    command: 'share.copyBegin' as const,
    input: itemCopyManifestSchema.extend({ feature: featureIdSchema }),
    output: z.object({ importId: z.string().uuid() })
};

export const itemCopyPut = {
    command: 'share.copyPut' as const,
    input: z.object({
        importId: z.string().uuid(),
        index: z.number().int().nonnegative(),
        data: z.string().max(ITEM_COPY_CHUNK_CHARS)
    }),
    output: z.object({ received: z.number().int().nonnegative() })
};

/**
 * Vérifie le paquet, puis écrit l'élément d'un seul tenant. `locked` : le palier
 * gardé veut le coffre ouvert. `feature` redit celle du transfert : c'est sur
 * elle que le serveur prévient ceux qui regardent la liste d'arrivée.
 */
export const itemCopyCommit = {
    command: 'share.copyCommit' as const,
    input: z.object({ importId: z.string().uuid(), feature: featureIdSchema }),
    output: z.object({ itemId: z.string() })
};

export const sharingCommands = [
    shareGet,
    shareSet,
    itemGrantList,
    itemGrantSet,
    itemMovePreview,
    itemMove,
    itemCopyPlan,
    itemCopyExport,
    itemCopyChunk,
    itemCopyTarget,
    itemCopyBegin,
    itemCopyPut,
    itemCopyCommit
] as const;
