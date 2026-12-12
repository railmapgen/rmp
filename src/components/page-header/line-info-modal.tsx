import {
    AlertDialog,
    AlertDialogBody,
    AlertDialogCloseButton,
    AlertDialogContent,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogOverlay,
    Badge,
    Box,
    Button,
    FormControl,
    FormErrorMessage,
    FormLabel,
    HStack,
    IconButton,
    Input,
    Modal,
    ModalBody,
    ModalCloseButton,
    ModalContent,
    ModalFooter,
    ModalHeader,
    ModalOverlay,
    Select,
    SimpleGrid,
    Stack,
    Spinner,
    Text,
    Textarea,
} from '@chakra-ui/react';
import { RmgLineBadge } from '@railmapgen/rmg-components';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { MdAltRoute, MdClose, MdEdit } from 'react-icons/md';
import type { LineDefinition, LineOperatingStatus } from '../../constants/line-definitions';
import { useRootDispatch } from '../../redux';
import { ParamGraph, saveGraph } from '../../redux/param/param-slice';
import {
    assignLineSection,
    getLineAssignmentTargets,
    getLineEndpointsLabel,
    getLineTopology,
    getStationLabel,
    isOpeningDateValid,
    reconcileLineDefinitions,
    unassignLineDefinition,
} from '../../util/line-definitions';
import { LineExport } from '../../util/line-export';
import { useLineInformation } from '../../util/hooks';
import { LineIntervalModal } from './line-interval-modal';

const STATUSES: LineOperatingStatus[] = ['planned', 'construction', 'operating', 'closed'];

const LineSummaryRow = ({
    entry,
    graph,
    onEdit,
    onRemove,
    isLoading,
}: {
    entry: LineExport;
    graph: ParamGraph;
    onEdit: () => void;
    onRemove: () => void;
    isLoading: boolean;
}) => {
    const { t } = useTranslation();
    const { line, topology } = entry;
    const endpoints = getLineEndpointsLabel(graph, line, topology);
    const name = line.name.filter(Boolean).join(' / ');
    return (
        <Box borderWidth="1px" borderRadius="md" p="4" data-testid={`line-info-${line.id}`}>
            <HStack flexWrap="wrap" spacing="3">
                <RmgLineBadge
                    name={
                        topology.theme[0] === 'other' && topology.theme[1] === 'other'
                            ? topology.theme[2]
                            : topology.theme[1]
                    }
                    bg={topology.theme[2]}
                    fg={topology.theme[3]}
                />
                <Stack flex="1" minW="160px" spacing="0">
                    <Text fontWeight="semibold" noOfLines={1}>
                        {name || t('header.lineInfo.unnamed')}
                    </Text>
                    <Text fontSize="sm" color="gray.600" noOfLines={1}>
                        {endpoints}
                    </Text>
                    <Text fontSize="xs" color="gray.500">
                        {line.lineNumber || '—'} · {t(`header.lineInfo.statuses.${line.status}`)}
                    </Text>
                </Stack>
                <Badge>{t(`header.download.2rmg.type.${topology.type.toLowerCase()}`)}</Badge>
                <HStack width={{ base: '100%', sm: 'auto' }} flexShrink="0">
                    <Button
                        size="sm"
                        leftIcon={<MdEdit />}
                        flex="1"
                        isDisabled={isLoading}
                        aria-label={`${t('header.lineInfo.edit')}: ${name || endpoints}`}
                        onClick={onEdit}
                    >
                        {t('header.lineInfo.edit')}
                    </Button>
                    <IconButton
                        size="sm"
                        variant="ghost"
                        icon={<MdClose />}
                        title={t('header.lineInfo.removeLine')}
                        aria-label={`${t('header.lineInfo.removeLine')}: ${endpoints}`}
                        isDisabled={isLoading}
                        onClick={onRemove}
                    />
                </HStack>
            </HStack>
            {entry.error && (
                <Text mt="2" fontSize="sm" color="orange.600">
                    {t(`header.lineInfo.${entry.error}`)}
                </Text>
            )}
        </Box>
    );
};

const LinePropertiesModal = ({
    entry,
    graph,
    onClose,
    onSave,
    onEditInterval,
}: {
    entry: LineExport;
    graph: ParamGraph;
    onClose: () => void;
    onSave: (patch: Partial<LineDefinition>) => void;
    onEditInterval: () => void;
}) => {
    const { t } = useTranslation();
    const { line, topology } = entry;
    const [draft, setDraft] = React.useState(() => ({
        name: [...line.name] as [string, string],
        lineNumber: line.lineNumber,
        openingDate: line.openingDate,
        operator: line.operator,
        status: line.status,
        exportStartStationId: line.exportStartStationId,
        notes: line.notes,
    }));
    const dateValid = isOpeningDateValid(draft.openingDate);
    const candidates = entry.startCandidates.length ? entry.startCandidates : topology.startCandidates;
    const setName = (index: 0 | 1, value: string) =>
        setDraft(current => {
            const name: [string, string] = [...current.name];
            name[index] = value;
            return { ...current, name };
        });
    const save = () => {
        onSave({
            ...draft,
            name: draft.name.map(item => item.trim()) as [string, string],
        });
        onClose();
    };
    const textField = (field: 'lineNumber' | 'openingDate' | 'operator' | 'notes', multiline = false) => (
        <FormControl isInvalid={field === 'openingDate' && !dateValid}>
            <FormLabel fontSize="sm">{t(`header.lineInfo.${field}`)}</FormLabel>
            {multiline ? (
                <Textarea
                    size="sm"
                    value={draft[field]}
                    aria-label={t(`header.lineInfo.${field}`)}
                    onChange={event => setDraft(current => ({ ...current, [field]: event.target.value }))}
                />
            ) : (
                <Input
                    size="sm"
                    type="text"
                    placeholder={field === 'openingDate' ? 'YYYY-MM-DD' : undefined}
                    value={draft[field]}
                    aria-label={t(`header.lineInfo.${field}`)}
                    onChange={event => setDraft(current => ({ ...current, [field]: event.target.value }))}
                />
            )}
            {field === 'openingDate' && <FormErrorMessage>{t('header.lineInfo.invalidDate')}</FormErrorMessage>}
        </FormControl>
    );
    return (
        <Modal isOpen onClose={onClose} size="2xl" scrollBehavior="inside">
            <ModalOverlay />
            <ModalContent>
                <ModalHeader>{t('header.lineInfo.editTitle')}</ModalHeader>
                <ModalCloseButton />
                <ModalBody>
                    <SimpleGrid columns={{ base: 1, md: 2 }} spacing="3">
                        {([0, 1] as const).map(index => (
                            <FormControl key={index}>
                                <FormLabel fontSize="sm">
                                    {t(`header.download.2rmg.placeholder.${index === 0 ? 'chinese' : 'english'}`)}
                                </FormLabel>
                                <Input
                                    size="sm"
                                    value={draft.name[index]}
                                    aria-label={t(
                                        `header.download.2rmg.placeholder.${index === 0 ? 'chinese' : 'english'}`
                                    )}
                                    onChange={event => setName(index, event.target.value)}
                                />
                            </FormControl>
                        ))}
                        {textField('lineNumber')}
                        {textField('openingDate')}
                        {textField('operator')}
                        <FormControl>
                            <FormLabel fontSize="sm">{t('header.lineInfo.status')}</FormLabel>
                            <Select
                                size="sm"
                                value={draft.status}
                                aria-label={t('header.lineInfo.status')}
                                onChange={event =>
                                    setDraft(current => ({
                                        ...current,
                                        status: event.target.value as LineOperatingStatus,
                                    }))
                                }
                            >
                                {STATUSES.map(status => (
                                    <option key={status} value={status}>
                                        {t(`header.lineInfo.statuses.${status}`)}
                                    </option>
                                ))}
                            </Select>
                        </FormControl>
                        <FormControl>
                            <FormLabel fontSize="sm">{t('header.lineInfo.exportStart')}</FormLabel>
                            <Select
                                size="sm"
                                value={draft.exportStartStationId}
                                aria-label={t('header.lineInfo.exportStart')}
                                onChange={event =>
                                    setDraft(current => ({ ...current, exportStartStationId: event.target.value }))
                                }
                            >
                                {candidates.map(id => (
                                    <option key={id} value={id}>
                                        {getStationLabel(graph, id)}
                                    </option>
                                ))}
                            </Select>
                        </FormControl>
                        {textField('notes', true)}
                    </SimpleGrid>
                </ModalBody>
                <ModalFooter gap="2">
                    <Button
                        colorScheme="blue"
                        leftIcon={<MdAltRoute />}
                        mr="auto"
                        aria-label={`${t('header.lineInfo.adjustInterval')}: ${getLineEndpointsLabel(graph, line, topology)}`}
                        onClick={onEditInterval}
                    >
                        {t('header.lineInfo.adjustInterval')}
                    </Button>
                    <Button variant="outline" onClick={onClose}>
                        {t('cancel')}
                    </Button>
                    <Button colorScheme="blue" isDisabled={!dateValid} onClick={save}>
                        {t('header.lineInfo.save')}
                    </Button>
                </ModalFooter>
            </ModalContent>
        </Modal>
    );
};

const UnassignedLineRow = ({
    line,
    graph,
    onAssign,
    isLoading,
}: {
    line: LineDefinition;
    graph: ParamGraph;
    onAssign: (targetId?: string) => void;
    isLoading: boolean;
}) => {
    const { t } = useTranslation();
    const topology = getLineTopology(graph, line);
    const theme = topology.theme;
    const endpoints = getLineEndpointsLabel(graph, line, topology);
    const targets = getLineAssignmentTargets(graph, line.id).filter(
        target => getLineTopology(graph, target).stationIds.length >= 2
    );
    const [targetId, setTargetId] = React.useState('new');
    const selectedTarget = targets.some(item => item.id === targetId) ? targetId : 'new';
    return (
        <Box borderWidth="1px" borderRadius="md" p="4">
            <HStack flexWrap="wrap" spacing="3">
                <RmgLineBadge
                    name={theme[0] === 'other' && theme[1] === 'other' ? theme[2] : theme[1]}
                    bg={theme[2]}
                    fg={theme[3]}
                />
                <Text flex="1" minW="120px">
                    {endpoints}
                </Text>
                <HStack width={{ base: '100%', sm: 'auto' }}>
                    <Select
                        size="sm"
                        width={{ base: '100%', sm: '220px' }}
                        value={selectedTarget}
                        isDisabled={isLoading}
                        aria-label={`${t('header.lineInfo.assignmentTarget')}: ${endpoints}`}
                        onChange={event => setTargetId(event.target.value)}
                    >
                        <option value="new">{t('header.lineInfo.newLine')}</option>
                        {targets.map(item => (
                            <option key={item.id} value={item.id}>
                                {item.name.filter(Boolean).join(' / ') || t('header.lineInfo.unnamed')}
                                {' · '}
                                {getLineEndpointsLabel(graph, item)}
                            </option>
                        ))}
                    </Select>
                    <Button
                        size="sm"
                        colorScheme="blue"
                        flexShrink="0"
                        isDisabled={isLoading}
                        aria-label={`${t('header.lineInfo.assignInterval')}: ${endpoints}`}
                        onClick={() => onAssign(selectedTarget === 'new' ? undefined : selectedTarget)}
                    >
                        {t('header.lineInfo.assignInterval')}
                    </Button>
                </HStack>
            </HStack>
        </Box>
    );
};

export const LineInfoModal = ({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) => {
    const { t } = useTranslation();
    const dispatch = useRootDispatch();
    const { graph, entries: lineEntries, unassigned, isLoading, error } = useLineInformation(isOpen);
    const entries = lineEntries.filter(entry => entry.topology.stationIds.length >= 2);
    const available = entries.filter(entry => !entry.error);
    const unavailable = entries.filter(entry => entry.error);
    const [propertyLineId, setPropertyLineId] = React.useState<string>();
    const [intervalLineId, setIntervalLineId] = React.useState<string>();
    const propertyEntry = entries.find(entry => entry.line.id === propertyLineId);
    const intervalLine = graph.attributes?.lineDefinitions?.find(line => line.id === intervalLineId);
    const close = () => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        setPropertyLineId(undefined);
        setIntervalLineId(undefined);
        onClose();
    };
    const update = (id: string, patch: Partial<LineDefinition>) => {
        const definitions = window.graph.getAttribute('lineDefinitions') ?? [];
        window.graph.setAttribute(
            'lineDefinitions',
            definitions.map(line => (line.id === id ? { ...line, ...patch } : line))
        );
        dispatch(saveGraph(window.graph.export()));
    };
    const apply = (next: ParamGraph) => {
        window.graph.replaceAttributes(structuredClone(next.attributes));
        dispatch(saveGraph(window.graph.export()));
    };
    const [isRestoreConfirmOpen, setIsRestoreConfirmOpen] = React.useState(false);
    const restoreOverlayRef = React.useRef<HTMLButtonElement>(null);
    // Discard every authored definition and re-derive one line per themed component.
    const restoreDefault = () => {
        setIsRestoreConfirmOpen(false);
        apply(
            reconcileLineDefinitions({
                ...window.graph.export(),
                attributes: {
                    ...window.graph.graphAttributes,
                    lineDefinitions: undefined,
                    unassignedLineEdgeIds: undefined,
                },
            })
        );
    };
    const renderLine = (entry: LineExport) => (
        <LineSummaryRow
            key={entry.line.id}
            entry={entry}
            graph={graph}
            isLoading={isLoading}
            onEdit={() => setPropertyLineId(entry.line.id)}
            onRemove={() => apply(unassignLineDefinition(window.graph.export(), entry.line.id))}
        />
    );
    return (
        <>
            <Modal isOpen={isOpen} onClose={close} size="4xl" scrollBehavior="inside" blockScrollOnMount={false}>
                <ModalOverlay />
                <ModalContent>
                    <ModalHeader>{t('header.lineInfo.title')}</ModalHeader>
                    <ModalCloseButton />
                    <ModalBody>
                        <Stack spacing="4" aria-busy={isLoading}>
                            <Text fontSize="sm">{t('header.lineInfo.help')}</Text>
                            {isLoading && (
                                <HStack role="status" justify="center" py="6">
                                    <Spinner />
                                    <Text>{t('header.lineInfo.calculating')}</Text>
                                </HStack>
                            )}
                            {!isLoading && error && <Text color="red.600">{error}</Text>}
                            {!isLoading && !error && entries.length === 0 && unassigned.length === 0 && (
                                <Text>{t('header.download.2rmg.noline')}</Text>
                            )}
                            {available.map(renderLine)}
                            {unassigned.length > 0 && (
                                <>
                                    <Text as="h3" fontWeight="bold">
                                        {t('header.lineInfo.unassignedIntervals')}
                                    </Text>
                                    <Text fontSize="sm">{t('header.lineInfo.unassignedHelp')}</Text>
                                    {unassigned.map(line => (
                                        <UnassignedLineRow
                                            key={line.id}
                                            line={line}
                                            graph={graph}
                                            isLoading={isLoading}
                                            onAssign={targetId =>
                                                apply(assignLineSection(window.graph.export(), line.id, targetId))
                                            }
                                        />
                                    ))}
                                </>
                            )}
                            {unavailable.length > 0 && (
                                <Stack as="section" aria-label={t('header.lineInfo.unavailableLines')} spacing="4">
                                    <Text as="h3" fontWeight="bold">
                                        {t('header.lineInfo.unavailableLines')}
                                    </Text>
                                    {unavailable.map(renderLine)}
                                </Stack>
                            )}
                        </Stack>
                    </ModalBody>
                    <ModalFooter gap="2">
                        <Button
                            variant="outline"
                            colorScheme="red"
                            isDisabled={isLoading}
                            onClick={() => setIsRestoreConfirmOpen(true)}
                        >
                            {t('header.lineInfo.restoreDefault')}
                        </Button>
                        <Button variant="outline" onClick={close}>
                            {t('close')}
                        </Button>
                    </ModalFooter>
                </ModalContent>
            </Modal>
            <AlertDialog
                isOpen={isRestoreConfirmOpen}
                leastDestructiveRef={restoreOverlayRef}
                onClose={() => setIsRestoreConfirmOpen(false)}
            >
                <AlertDialogOverlay>
                    <AlertDialogContent>
                        <AlertDialogHeader>{t('header.lineInfo.restoreDefault')}</AlertDialogHeader>
                        <AlertDialogCloseButton />
                        <AlertDialogBody>{t('header.lineInfo.restoreDefaultConfirm')}</AlertDialogBody>
                        <AlertDialogFooter gap="2">
                            <Button ref={restoreOverlayRef} onClick={() => setIsRestoreConfirmOpen(false)}>
                                {t('cancel')}
                            </Button>
                            <Button colorScheme="red" onClick={restoreDefault}>
                                {t('header.lineInfo.restoreDefault')}
                            </Button>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialogOverlay>
            </AlertDialog>
            {isOpen && !isLoading && propertyEntry && (
                <LinePropertiesModal
                    key={propertyEntry.line.id}
                    graph={graph}
                    entry={propertyEntry}
                    onClose={() => setPropertyLineId(undefined)}
                    onSave={patch => update(propertyEntry.line.id, patch)}
                    onEditInterval={() => {
                        // Keep the properties modal mounted underneath so closing the
                        // interval modal returns to it instead of closing both.
                        setIntervalLineId(propertyEntry.line.id);
                    }}
                />
            )}
            {isOpen && !isLoading && intervalLine && (
                <LineIntervalModal
                    key={intervalLine.id}
                    graph={graph}
                    line={intervalLine}
                    onClose={() => setIntervalLineId(undefined)}
                    onApply={preview => {
                        apply(preview);
                        setIntervalLineId(undefined);
                    }}
                />
            )}
        </>
    );
};
