import {
    AlertDialog,
    AlertDialogBody,
    AlertDialogContent,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogOverlay,
    Button,
    Flex,
    IconButton,
    Modal,
    ModalBody,
    ModalCloseButton,
    ModalContent,
    ModalFooter,
    ModalHeader,
    ModalOverlay,
    Tooltip,
} from '@chakra-ui/react';
import { RmgFields, RmgFieldsField, RmgLineBadge } from '@railmapgen/rmg-components';
import { MonoColour } from '@railmapgen/rmg-palette-resources';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { MdDelete, MdDownload, MdUpload } from 'react-icons/md';
import { MasterParam } from '../../constants/master';
import { MiscNodeType } from '../../constants/nodes';
import { useRootDispatch, useRootSelector } from '../../redux';
import { saveGraph } from '../../redux/param/param-slice';
import { refreshNodesThunk } from '../../redux/runtime/runtime-slice';
import { getContrastingColor } from '../../util/color';
import { downloadAs } from '../../util/download';
import { MasterImport } from './master-import';

interface MasterManagerEntry {
    attrs: MasterParam;
    count: number;
}

const getMasterManagerEntries = (graph: typeof window.graph): MasterManagerEntry[] => {
    const entries = new Map<string | undefined, MasterManagerEntry>();
    graph
        .filterNodes(node => graph.getNodeAttribute(node, 'type') === MiscNodeType.Master)
        .forEach(node => {
            const attrs = graph.getNodeAttributes(node)[MiscNodeType.Master]!;
            const existing = entries.get(attrs.randomId);
            if (existing) {
                existing.count += 1;
            } else {
                entries.set(attrs.randomId, { attrs: structuredClone(attrs), count: 1 });
            }
        });
    return [...entries.values()];
};

const isDefaultMasterLabel = (label: string | undefined, randomId: string | undefined) =>
    !label || label === randomId || label === 'New SVG';

export const MasterManager = (props: { isOpen: boolean; onClose: () => void }) => {
    const { isOpen, onClose } = props;
    const { t } = useTranslation();
    const {
        refresh: { nodes: refreshNodes },
    } = useRootSelector(state => state.runtime);
    const graph = React.useRef(window.graph);
    const dispatch = useRootDispatch();

    const [list, setList] = React.useState<MasterManagerEntry[]>([]);
    React.useEffect(() => {
        if (isOpen) {
            setList(getMasterManagerEntries(graph.current));
        }
    }, [isOpen, refreshNodes]);

    const [importTarget, setImportTarget] = React.useState<{ isOpen: boolean; randomId: string | undefined }>({
        isOpen: false,
        randomId: undefined,
    });
    const [deleteTarget, setDeleteTarget] = React.useState<{
        randomId: string | undefined;
        label: string;
        count: number;
    } | null>(null);
    const cancelDeleteRef = React.useRef<HTMLButtonElement>(null);

    const handleReplace = (param: MasterParam) => {
        graph.current
            .filterNodes(
                node =>
                    graph.current.getNodeAttribute(node, 'type') === MiscNodeType.Master &&
                    graph.current.getNodeAttributes(node)[MiscNodeType.Master]!.randomId === importTarget.randomId
            )
            .forEach(node => {
                const newParam = structuredClone(param);
                const nodeAttrs = graph.current.getNodeAttributes(node);
                const attrs = structuredClone(nodeAttrs[MiscNodeType.Master]!);

                if (newParam.randomId === attrs.randomId) {
                    if (
                        !isDefaultMasterLabel(attrs.label, attrs.randomId) &&
                        isDefaultMasterLabel(newParam.label, newParam.randomId)
                    ) {
                        newParam.label = attrs.label;
                    }
                    if (attrs.labelColorBg) {
                        newParam.labelColorBg = attrs.labelColorBg;
                        newParam.labelColorFg = attrs.labelColorFg ?? getContrastingColor(attrs.labelColorBg);
                    }
                }

                const getComponentValue = (query: string, type: string) => {
                    const component = attrs.components.find(c => c.id === query && c.type === type);
                    return component ? structuredClone(component.value ?? component.defaultValue) : undefined;
                };

                newParam.components.forEach((c, i) => {
                    newParam.components[i].value = getComponentValue(c.id, c.type) ?? structuredClone(c.defaultValue);
                });
                if (newParam.color !== undefined) {
                    newParam.color.value = attrs.color
                        ? structuredClone(attrs.color.value ?? attrs.color.defaultValue)
                        : structuredClone(newParam.color.defaultValue);
                }
                graph.current.mergeNodeAttributes(node, { [MiscNodeType.Master]: newParam });
            });
        dispatch(saveGraph(graph.current.export()));
        dispatch(refreshNodesThunk());
    };

    const handleDownload = (p: MasterParam) => {
        const components = structuredClone(p.components);
        components.forEach(c => {
            c.value = c.defaultValue;
        });

        const param: Record<string, unknown> = {
            id: p.randomId,
            type: p.nodeType,
            label: p.label,
            svgs: p.svgs,
            components,
            core: p.core,
            transform: p.transform,
            version: p.version,
        };
        if (p.version !== 4 && p.color) {
            param.color = { ...p.color, value: p.color.defaultValue };
        }
        downloadAs(`RMP_Master_Node_${new Date().valueOf()}.json`, 'application/json', JSON.stringify(param));
    };

    const handleRemove = (type: string | undefined) => {
        graph.current
            .filterNodes(
                node =>
                    graph.current.getNodeAttribute(node, 'type') === MiscNodeType.Master &&
                    graph.current.getNodeAttributes(node)[MiscNodeType.Master]!.randomId === type
            )
            .forEach(node => {
                graph.current.dropNode(node);
            });
        setDeleteTarget(null);
        dispatch(saveGraph(graph.current.export()));
        dispatch(refreshNodesThunk());
    };

    const handleSetLabel = (randomId: string | undefined, label: string) => {
        graph.current
            .filterNodes(
                node =>
                    graph.current.getNodeAttribute(node, 'type') === MiscNodeType.Master &&
                    graph.current.getNodeAttributes(node)[MiscNodeType.Master]!.randomId === randomId
            )
            .forEach(node => {
                const current = graph.current.getNodeAttribute(node, MiscNodeType.Master)!;
                graph.current.mergeNodeAttributes(node, { [MiscNodeType.Master]: { ...current, label } });
            });
        dispatch(saveGraph(graph.current.export()));
        dispatch(refreshNodesThunk());
    };

    const fields = list.map(({ attrs, count }) => {
        const displayLabel = attrs.label ?? t('panel.details.nodes.master.undefined');
        const field: RmgFieldsField[] = [
            {
                label: t('header.settings.procedures.masterManager.id'),
                type: 'custom',
                component: (
                    <RmgLineBadge
                        name={attrs.randomId ?? 'undefined'}
                        fg={attrs.labelColorFg ?? MonoColour.white}
                        bg={attrs.labelColorBg ?? '#000000'}
                    />
                ),
            },
            {
                label: t('header.settings.procedures.masterManager.label'),
                type: 'input',
                value: displayLabel,
                onChange: value => handleSetLabel(attrs.randomId, value),
                hidden: !attrs.randomId,
            },
            {
                label: t('header.settings.procedures.masterManager.label'),
                type: 'output',
                value: displayLabel,
                hidden: !!attrs.randomId,
            },
            {
                label: t('header.settings.procedures.masterManager.type'),
                type: 'custom',
                component: (
                    <RmgLineBadge
                        name={t(`header.settings.procedures.masterManager.types.${attrs.nodeType}`)}
                        fg={MonoColour.white}
                        bg={attrs.nodeType === 'MiscNode' ? '#FF8651' : '#51BC00'}
                    />
                ),
            },
            {
                label: t('header.settings.procedures.masterManager.count'),
                type: 'output',
                value: count.toString(),
                minW: 60,
            },
        ];
        return (
            <Flex width="100%" direction="row" alignItems="center" key={attrs.randomId ?? '__undefined__'}>
                <RmgFields fields={field} minW="100px" />
                <Flex direction="row" ml="auto" gap={1}>
                    <Tooltip label={t('upload')}>
                        <IconButton
                            aria-label={t('upload')}
                            icon={<MdUpload />}
                            onClick={() => setImportTarget({ isOpen: true, randomId: attrs.randomId })}
                        />
                    </Tooltip>
                    <Tooltip label={t('header.download.2rmg.download')}>
                        <IconButton
                            aria-label={t('header.download.2rmg.download')}
                            icon={<MdDownload />}
                            onClick={() => handleDownload(attrs)}
                            isDisabled={!attrs.randomId}
                        />
                    </Tooltip>
                    <Tooltip label={t('remove')}>
                        <IconButton
                            aria-label={t('remove')}
                            icon={<MdDelete />}
                            onClick={() =>
                                setDeleteTarget({
                                    randomId: attrs.randomId,
                                    label: displayLabel,
                                    count,
                                })
                            }
                        />
                    </Tooltip>
                </Flex>
            </Flex>
        );
    });

    return (
        <Modal isOpen={isOpen} onClose={onClose} size="xl" scrollBehavior="inside">
            <ModalOverlay />
            <ModalContent>
                <ModalHeader>{t('header.settings.procedures.masterManager.title')}</ModalHeader>
                <ModalCloseButton />

                <ModalBody width="100%">
                    {fields}
                    <MasterImport
                        isOpen={importTarget.isOpen}
                        onClose={() => setImportTarget({ isOpen: false, randomId: undefined })}
                        onSubmit={handleReplace}
                    />
                    <AlertDialog
                        isOpen={!!deleteTarget}
                        leastDestructiveRef={cancelDeleteRef}
                        onClose={() => setDeleteTarget(null)}
                    >
                        <AlertDialogOverlay>
                            <AlertDialogContent>
                                <AlertDialogHeader fontSize="lg" fontWeight="bold">
                                    {t('header.settings.procedures.masterManager.deleteConfirmTitle')}
                                </AlertDialogHeader>
                                <AlertDialogBody>
                                    {deleteTarget &&
                                        t('header.settings.procedures.masterManager.deleteConfirmContent', {
                                            count: deleteTarget.count,
                                            label: deleteTarget.label,
                                        })}
                                </AlertDialogBody>
                                <AlertDialogFooter>
                                    <Button ref={cancelDeleteRef} onClick={() => setDeleteTarget(null)}>
                                        {t('cancel')}
                                    </Button>
                                    <Button
                                        colorScheme="red"
                                        onClick={() => deleteTarget && handleRemove(deleteTarget.randomId)}
                                        ml={3}
                                    >
                                        {t('remove')}
                                    </Button>
                                </AlertDialogFooter>
                            </AlertDialogContent>
                        </AlertDialogOverlay>
                    </AlertDialog>
                </ModalBody>

                <ModalFooter>
                    <Button colorScheme="blue" variant="outline" mr="1" onClick={onClose}>
                        {t('close')}
                    </Button>
                </ModalFooter>
            </ModalContent>
        </Modal>
    );
};
